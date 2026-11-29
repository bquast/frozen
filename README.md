# Ice Palace

The next level after Snow Village. An ice palace grows on a frozen lake when the kid waves the hands.
For Meta Quest 3 (WebXR), with hand tracking or with controllers.
three.js r187 classic-script build (the same file as in xmas). No CDN.
`copilot.js` is the same file as in xmas, ski and casatrack (PeerJS 1.5.5 and qrcode-generator 2.0.4 inside, MIT).

## How it plays
- The kid starts on the frozen lake. A magic seed floats in the middle, with a beam of light.
- Each wave of a hand (or of a magic wand) sends sparkles. A magic wisp flies from the hand to the palace, and one part grows with a chime.
- A pinch (hands) or the trigger, grip and A/B/X/Y buttons (controllers) also help.
- The palace grows in 47 steps: the snowflake floor, the great hall, the arcades, the gatehouses, the big crystals, six towers, the dome, the spire and the star.
- When the star grows, there are fireworks. Then the ice carries the kid slowly through the front gate into the hall (GO IN option).
- In the hall, 15 more steps grow: the magic fountain, six ice sculptures (penguin, bunny, reindeer, snowman, owl, seal) and the chandelier.
- After that, each wave makes an ice flower grow near the kid.
- There is no text, no score and no way to fail.

## Controls
- Hands: wave to grow, pinch for a sparkle burst.
- Controllers: left stick walks, right stick turns (smooth, or snap with the TURN option).
- On screen: hold the mouse button (or space) to wave, W A S D walks, mouse looks.

## Copilot (the Mac sees along)
1. On the Mac, open the page and push BE COPILOT. The Mac shows a QR code.
2. Scan the QR code with the Quest. The game opens on the Quest and connects.
- `C` on the Mac: the view of the kid, or the view from behind.
- Buttons: GROW MORE, GROW ALL NOW, START AGAIN, GO INSIDE, GO OUTSIDE, FIREWORKS, MUSIC, GROW (SLOW / NORMAL / FAST), GO IN (GLIDE / JUMP / STAY), WALK, TURN, SNOW.
- `?peer=host:port` uses your own PeerServer.

## Deploy
GitHub Pages from the `master` branch. All files are in the root.
