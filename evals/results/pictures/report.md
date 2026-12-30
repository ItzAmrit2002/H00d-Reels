# Pictures

Made by `npm run eval -- report` from the rows in this folder. The judge is Claude Opus 5.5. On material with known answers it got 31 of 32 right and missed: plan 5 fit.

| Variant | Model | Cases | Shows the scene | Clean | Character right | Pose right | Obvious damage caught | Subtle damage caught | Good ones passed | Judge test | Cost of a check | Time | Failed tries |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | Claude Sonnet 5.6 | 8 | 100% ±38 | 88% ±24 | 100% ±75 | 75% ±49 | 100% ±75 | 75% ±49 | 100% ±43 | 88% ±24 | $0.019 | 7 s | 0 |

The number after ± is half of the 95% interval. Where every case scored the same, it shows how much so few cases can miss. Bold is a difference to the first variant that is larger than chance, in points.

- **Shows the scene:** the picture fits the words, and what was described is there
- **Clean:** no writing, frames, extra people or broken things
- **Character right:** there once, the same as in its drawing, face visible
- **Pose right:** the character does what was asked for
- **Obvious damage caught:** copies with big writing, a frame, a collage or the wrong picture that the app's check rejects
- **Subtle damage caught:** copies with a small misspelled sign, an extra character or a twisted object that the app's check rejects
- **Good ones passed:** good pictures that the app's check accepts
- **Judge test:** damaged copies that the judge marks lower than the picture itself

## baseline: Claude Sonnet 5.6

| Case | Shows the scene | Clean | Character right | Pose right | Obvious damage caught | Subtle damage caught | Good ones passed | Judge test | What was wrong | Picture | Damaged copy |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| snowy-phone | 100% | 100% | 100% | 100% | 100% | – | 100% | 100% | nothing | ![](inputs/snowy-phone-d06d093a35ab.png) | ![](inputs/snowy-phone-d06d093a35ab-swapped.jpg) |
| battery-ions | 100% | 100% | – | – | 100% | – | 100% | 100% | nothing | ![](inputs/battery-ions-016ea9e4f6bb.png) | ![](inputs/battery-ions-016ea9e4f6bb-writing.jpg) |
| cable-ship | 100% | 100% | 100% | 0% | 100% | – | 100% | 100% | pose: Snail stands with arms slightly out, not pointing down at the water. | ![](inputs/cable-ship-bc26ccf91c3b.png) | ![](inputs/cable-ship-bc26ccf91c3b-frame.jpg) |
| cable-seabed | 100% | 100% | – | – | 100% | – | 100% | 100% | nothing | ![](inputs/cable-seabed-a4a0461f606d.png) | ![](inputs/cable-seabed-a4a0461f606d-collage.jpg) |
| clock-orbit | 100% | 0% | 100% | 100% | – | 100% | – | 100% | clean: Clock face shows readable Roman numerals, which counts as visible writing; otherwise clean. | ![](inputs/clock-orbit-36ca083e163d.png) | ![](inputs/clock-orbit-36ca083e163d-extra.jpg) |
| lightning-bolt | 100% | 100% | – | – | – | 100% | 100% | 100% | nothing | ![](inputs/lightning-bolt-f951ed92e3ba.png) | ![](inputs/lightning-bolt-f951ed92e3ba-sign.jpg) |
| thunder-ears | 100% | 100% | 100% | 100% | – | 0% | 100% | 0% | missed: melted; the judge missed: melted | ![](inputs/thunder-ears-2aa1a385fb22.png) | ![](inputs/thunder-ears-2aa1a385fb22-melted.jpg) |
| torn-code | 100% | 100% | – | – | – | 100% | 100% | 100% | nothing | ![](inputs/torn-code-8ec5574db157.png) | ![](inputs/torn-code-8ec5574db157-extra.jpg) |
