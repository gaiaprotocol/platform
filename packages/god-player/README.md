# God player

Plays the animated characters of The Gods: the skeleton data the artists exported (JSON and texture atlas) drawn with WebGL.

It is written from scratch and reads only the data, so it carries no third-party runtime license. It supports exactly what the six god characters use:

- bones with normal inheritance (no IK, transform, path or physics constraints)
- region, mesh (weighted) and linked mesh attachments
- several skins worn at once, with the default skin filling gaps
- rotate, translate, scale, attachment and rgba timelines with bezier or stepped curves

New animation files that use anything else make `Skeleton` throw instead of drawing something wrong. Extend it before using them.

Its poses match the official runtime's: across these files the world vertices of every drawn attachment differ by under one skeleton unit, where the official runtime approximates bezier curves with line segments.

## Drawing

The canvas gets its size from CSS, and the player draws at that size in device pixels (at most 2048 across), drawing again when the size changes. The atlases are packed at 0.4 to 0.5 of the skeleton's scale, so on most screens a texel covers more than one pixel. Drawing at fewer pixels and letting the browser scale the canvas up, as the first version did, blurred the pictures and widened every thin gap between two pieces into a visible crack.

Textures are sampled smoothly, so a picture keeps its shape while bones move it by fractions of a texel. Each piece samples only inside its own packed rectangle (`regionBounds`): smooth sampling would otherwise blend in the transparent padding around it and draw a faint seam where two pieces meet, such as across a face or between tiles of a background.

## Many gods at once

`GodPlayer` has a WebGL canvas to itself, and browsers let a page have only about sixteen of those. `Crowd` is for pages with more gods than that, such as a timeline where everyone is one. It draws all gods of one kind on the same canvas, one after the other, and copies each to where people see it. There are six kinds, so six canvases are enough for any number of gods. It draws only what is on the screen, and small faces half as often. Canvases that are far from the screen give their memory back.

The files of a kind are one to three megabytes, and load when the first god of that kind comes near the screen. Until then, or when someone has to save data, a god is its still picture (`still`), which can wear the mask as well.

Pictures that are drawn much larger than they are packed get sixteen texels blended for each pixel (`fine`), which keeps their lines smooth.

## The mask

`Crowd` can put half a mask on a god: it ends along the nose, leaves a hole for the eye, and moves with the head. Where that is in a face, `src/faces.ts` says. Gods of one kind have their faces in the same place, whatever parts they wear, so this had to be measured only six times. Measure again when the skeletons change.
