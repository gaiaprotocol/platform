# God player

Plays the animated characters of The Gods: the skeleton data the artists exported (JSON and texture atlas) drawn with WebGL.

It is written from scratch and reads only the data, so it carries no third-party runtime license. It supports exactly what the six god characters use:

- bones with normal inheritance (no IK, transform, path or physics constraints)
- region, mesh (weighted) and linked mesh attachments
- several skins worn at once, with the default skin filling gaps
- rotate, translate, scale, attachment and rgba timelines with bezier or stepped curves

New animation files that use anything else make `Skeleton` throw instead of drawing something wrong. Extend it before using them.
