import type { Skeleton } from "./skeleton.ts";

/** The part of the world a canvas shows, in skeleton units (y up). */
export interface View {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * "smooth" blends neighbouring texels, so pictures keep their shape while
 * bones move them by fractions of a texel; "sharp" takes the nearest texel.
 */
export type Filter = "smooth" | "sharp";

const VERTEX_SHADER = `
attribute vec2 position;
attribute vec2 uv;
attribute vec4 color;
attribute vec4 bounds;
uniform vec4 view;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vBounds;
void main() {
  vUv = uv;
  vBounds = bounds;
  vColor = vec4(color.rgb * color.a, color.a);
  gl_Position = vec4((position - view.xy) / view.zw * 2.0 - 1.0, 0.0, 1.0);
}`;

// Texture coordinates on a 2048-texel page need more precision than mediump
// gives on phones, or pictures wobble as they move.
const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D page;
varying vec2 vUv;
varying vec4 vColor;
varying vec4 vBounds;
void main() {
  gl_FragColor = texture2D(page, clamp(vUv, vBounds.xy, vBounds.zw)) * vColor;
}`;

/** Position (2), texture coordinate (2), color (4) and region bounds (4). */
const FLOATS_PER_VERTEX = 12;

/** Draws a posed skeleton with WebGL 1. Textures are premultiplied on upload. */
export class Renderer {
  private readonly gl: WebGLRenderingContext;
  private readonly view: WebGLUniformLocation | null;
  private readonly textures: WebGLTexture[] = [];
  private vertices = new Float32Array(FLOATS_PER_VERTEX * 4096);
  private indices = new Uint16Array(4096 * 3);
  private world: number[] = [];

  constructor(canvas: HTMLCanvasElement) {
    // The picture is opaque, so the canvas needs no alpha, depth or stencil.
    const gl = canvas.getContext("webgl", {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      premultipliedAlpha: true,
    });
    if (!gl) throw new Error("WebGL is not available");
    this.gl = gl;
    const compile = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("Could not create a shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(shader) ?? "");
      return shader;
    };
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "");
    gl.useProgram(program);
    this.view = gl.getUniformLocation(program, "view");

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    const stride = FLOATS_PER_VERTEX * 4;
    for (const [name, size, offset] of [
      ["position", 2, 0],
      ["uv", 2, 8],
      ["color", 4, 16],
      ["bounds", 4, 32],
    ] as const) {
      const location = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, stride, offset);
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Uploads atlas pages, in page order. */
  setPages(images: TexImageSource[], filter: Filter = "smooth") {
    const gl = this.gl;
    for (const texture of this.textures) gl.deleteTexture(texture);
    this.textures.length = 0;
    for (const image of images) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      const sampling = filter === "smooth" ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, sampling);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, sampling);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.textures.push(texture);
    }
  }

  draw(skeleton: Skeleton, view: View) {
    const gl = this.gl;
    const { x, y, width, height } = view;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform4f(this.view, x, y, width, height);

    let page = -1;
    let vertexCount = 0;
    let indexCount = 0;
    const flush = () => {
      if (!indexCount) return;
      const texture = this.textures[page];
      if (!texture) throw new Error(`Atlas page ${page} was not loaded`);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        this.vertices.subarray(0, vertexCount * FLOATS_PER_VERTEX),
        gl.DYNAMIC_DRAW,
      );
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, this.indices.subarray(0, indexCount), gl.DYNAMIC_DRAW);
      gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
      vertexCount = 0;
      indexCount = 0;
    };

    for (const slot of skeleton.slots) {
      const attachment = skeleton.attachmentOf(slot);
      if (!attachment) continue;
      const [r, g, b, a] = slot.color.map((value, i) => value * (attachment.color[i] ?? 1)) as [
        number,
        number,
        number,
        number,
      ];
      if (a <= 0) continue;
      const count = attachment.uvs.length / 2;
      if (attachment.page !== page || vertexCount + count > 65535) {
        flush();
        page = attachment.page;
      }
      this.reserve(vertexCount + count, indexCount + attachment.triangles.length);
      const world = skeleton.worldVertices(slot, attachment, this.world);
      const [u0, v0, u1, v1] = attachment.bounds;
      for (let i = 0; i < count; i++) {
        const o = (vertexCount + i) * FLOATS_PER_VERTEX;
        this.vertices.set(
          [
            world[i * 2] ?? 0,
            world[i * 2 + 1] ?? 0,
            attachment.uvs[i * 2] ?? 0,
            attachment.uvs[i * 2 + 1] ?? 0,
            r,
            g,
            b,
            a,
            u0,
            v0,
            u1,
            v1,
          ],
          o,
        );
      }
      for (let i = 0; i < attachment.triangles.length; i++) {
        this.indices[indexCount + i] = vertexCount + (attachment.triangles[i] ?? 0);
      }
      vertexCount += count;
      indexCount += attachment.triangles.length;
    }
    flush();
  }

  dispose() {
    for (const texture of this.textures) this.gl.deleteTexture(texture);
    this.textures.length = 0;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  private reserve(vertices: number, indices: number) {
    if (vertices * FLOATS_PER_VERTEX > this.vertices.length) {
      const grown = new Float32Array(vertices * FLOATS_PER_VERTEX * 2);
      grown.set(this.vertices);
      this.vertices = grown;
    }
    if (indices > this.indices.length) {
      const grown = new Uint16Array(indices * 2);
      grown.set(this.indices);
      this.indices = grown;
    }
  }
}
