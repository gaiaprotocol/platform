# God player

Plays the animated characters of The Gods: the skeleton data the artists exported (JSON and texture atlas) drawn with WebGL.

It is written from scratch and reads only the data, so it carries no third-party runtime license. It supports exactly what the six god characters use:

- bones with normal inheritance (no IK, transform, path or physics constraints)
- region, mesh (weighted) and linked mesh attachments
- several skins worn at once, with the default skin filling gaps
- rotate, translate, scale, attachment and rgba timelines with bezier or stepped curves

New animation files that use anything else make `Skeleton` throw instead of drawing something wrong. Extend it before using them.

It draws the square the collection's still images show (1024 units around the origin) at one texel per pixel, 512 × 512 for these files, which are packed at half scale. Textures are sampled sharply, as the files ask, and the browser scales the canvas up smoothly. Sampling smoothly instead leaves faint seams where two meshes meet, for example across a face.
