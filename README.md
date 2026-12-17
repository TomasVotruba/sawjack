# Sawjack

Tree felling simulator.

Pick a side, an angle and a height, then saw as deep as you want, as many times as you want. There is no notch button: two cuts that meet make a notch, the wood you leave is the hinge. The tree falls where the hinge and its lean send it, or it sits back and pinches the saw.

1. Saw flat on the stake side, about a quarter of the trunk.
2. Saw down at an angle above it, until both cuts meet and the notch falls out.
3. Saw from the opposite side, slightly above the notch corner, and leave a hinge.

A heavy forward leaner splits on that back cut. Use a plunge cut instead of step 3: the bar goes through behind the hinge and saws back to a strap, then a normal cut from the back releases the strap.

Start the plunge with the lower half of the bar tip, at 15° or more, and straighten the bar once the tip is buried. The upper half of the tip kicks the saw back.

```bash
npm install
npm run dev
npm test
```

- `src/physics.ts` - felling model, no rendering
- `src/fall.ts` - rigid body fall: hinge, stump, ground and branch contacts
- `src/tree.ts`, `src/textures.ts` - generated trunk, branches and textures
- `src/splinters.ts`, `src/dust.ts` - torn hinge fibres and impact dust
- `src/wedge.ts` - felling wedge and the axe swing that drives it
- `src/section.ts` - trunk carved by the cuts in a shader
- `src/saw.ts`, `src/sawdust.ts` - chainsaw model with a running chain, and the chips it throws out
- `src/sound.ts` - synthesised sounds, no audio files
- `src/scene.ts` - Three.js scene
- `src/main.ts` - controls and game loop

The physics is simplified. Not for training real tree felling.
