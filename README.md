# Sawjack

Tree felling simulator.

Cut a notch, make the back cut, leave a hinge. The tree falls where the hinge and its lean send it, or it sits back and pinches the saw.

```bash
npm install
npm run dev
npm test
```

- `src/physics.ts` - felling model, no rendering
- `src/scene.ts` - Three.js scene
- `src/main.ts` - controls and game loop

The physics is simplified. Not for training real tree felling.
