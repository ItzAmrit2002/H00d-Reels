# Scripts

Made by `npm run eval -- report` from the rows in this folder. The judge is Claude Opus 5.5. On material with known answers it got 31 of 32 right and missed: plan 5 fit.

| Variant | Model | Cases | Pictures match | Opening | Facts right | Drawable | Rules kept | Cost of a script | Time | Failed tries |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseline | Claude Sonnet 5.6 | 6 | 85% ±7 | 96% ±8 | 100% ±100 | 100% ±50 | 100% ±50 | $0.052 | 30 s | 0 |

The number after ± is half of the 95% interval. Where every case scored the same, it shows how much so few cases can miss. Bold is a difference to the first variant that is larger than chance, in points.

- **Pictures match:** how clearly the planned picture shows what is said, with the sound off. A picture that only fits the topic counts half
- **Opening:** six yes-or-no checks of the first line: concrete, leaves something open, plain, kept, at most 15 words, not a stock phrase
- **Facts right:** scripts without a single wrong claim
- **Drawable:** scenes that an image model can draw well
- **Rules kept:** demands of the app's own prompt that code can check

## baseline: Claude Sonnet 5.6

| Case | Pictures match | Opening | Facts right | Drawable | Rules kept | What was wrong |
| --- | --- | --- | --- | --- | --- | --- |
| phone-cold | 79% | 100% | 100% | 100% | 100% | scene 2 (topic): Frozen lake with an orange marble doesn't show lithium ions moving through a battery; it is just a cold setting plus an unclear symbol.; scene 4 (topic): Sagging character and sinking liquid in a tube hint at a drop, but a viewer wouldn't read it as voltage without words.; scene 7 (topic): Cozy room and thumbs-up fit the warm-up theme, but nothing shows charge becoming usable again. |
| sky-blue | 93% | 100% | 100% | 100% | 100% | scene 7 (topic): Lavender field under blue sky is a pleasant ending but doesn't show violet hidden in the sky. |
| runaway-sock | 94% | 83% | – | 100% | 100% | scene 1 (topic): Character peeking inside washer drum shows a planned escape mood, but the ninety-second countdown isn't visible; setting fits generally.; specific: Names a countdown and an escape, but not who or from what; washing machine context only implied. |
| hindi-moon | 79% | 100% | 100% | 100% | 100% | scene 4 (topic): Telescope and head-shaking hint at not seeing, but the moon's far side isn't shown; point needs words.; scene 6 (topic): Golden arc is a symbol for gravity; tidal locking slowing isn't understandable without words.; scene 7 (topic): Pretty moon at lakeside fits mood but doesn't show rotating yet always facing us. |
| own-inflation | 92% | – | – | 100% | 100% | scene 6 (topic): A leaking jar symbolizes the slow leak, but the word inflation isn't recognizable without the text; drawable scene. |
| own-notes | 75% | – | – | 100% | 100% | scene 1 (topic): An ant carrying a leaf shows the 'farmer' only symbolically; fifty million years can't be seen. It fits the creator's direction and is one clear scene.; scene 2 (topic): Ants carrying leaves is shown, but nothing shows them not eating the leaves. It is a clear overhead trail scene matching the direction. |

<details><summary>What was written</summary>

**phone-cold: The 30% Lie**

1. Your phone just died with thirty percent left? *[Dead at 30%?!]* (close) A snowy city park at blue dusk, a plain smartphone with a black blank screen lying on a frosty wooden bench, soft snowflakes, cool light with a warm orange streetlamp glow.
2. Blame the cold. My power depends on tiny lithium ions moving through me. *[Tiny ions, big job]* (wide) A wide frozen lake under a bright turquoise sky, snowy pine trees along the shore, one large glowing orange glass marble resting on the blue ice, crisp morning light.
3. Cold slows them down, along with my reactions. That raises my internal resistance. *[Resistance goes up]* (cutaway) A colorful cutaway diagram of a battery interior: a blue wall on the left, a green wall on the right, a thin porous divider between them, many large glowing orange beads crossing through pale liquid, frost on the edges.
4. So when your phone demands a burst of power, my voltage sags. *[Voltage sags]* (medium) An icy mountain ledge with a pink and purple sky, a tall clear glass tube half filled with glowing yellow liquid standing in the snow, sharp cold light, distant white peaks.
5. Too low, and it shuts down to protect itself. *[Safety shutdown]* (cutaway) A large plain smartphone with a glowing colorful blank screen, standing upright in deep snow, frost creeping over its edges, dark blue evening sky, dramatic cool light.
6. But that charge didn't simply vanish. Warm me gently in an inside pocket, *[Warm it gently]* (medium) Inside a giant cozy coat pocket with soft quilted red fabric walls, fuzzy golden lining, warm amber light glowing from below, a small patch of snowy sky visible through the opening above.
7. and much of it becomes usable again. I wasn't empty. Just cold! *[Not empty. Cold.]* (close) A cheerful warm room beside a round window showing falling snow, a steaming orange mug on a teal table, golden lamp light, bright cozy colors.

**sky-blue: The Case of the Missing Violet**

1. By the rules of physics, violet should be winning up there. So why blue? *[The Missing Violet]* (cutaway) A single vivid violet wildflower, large and close, seen from ground level against an enormous bright blue sky, rolling green hills far below, crisp morning sunlight, colorful clean illustrated style, flower placed slightly above center
2. Air molecules scatter short light waves the most. And violet waves are even shorter than blue. *[Shorter Waves Scatter More]* (cutaway) Microscopic view inside air: small paired spheres floating in deep navy space, a long lazy red light wave gliding past them, tight blue and violet waves striking them and splashing outward, glowing, clean colorful science illustration
3. So violet actually scatters even more strongly than blue. Case closed? Not quite. *[Violet Beats Blue?]* (cutaway) Extreme close-up of one air molecule shaped as two joined glassy spheres, a blue beam and a violet beam hitting it, the violet light bursting outward in a noticeably bigger, brighter starburst than the blue, dark background
4. Clue one: sunlight arrives with less violet than blue to begin with. *[Clue 1: The Supply]* (cutaway) The blazing Sun seen from high above Earth's curved atmosphere, pouring separate ribbons of colored light toward the planet, a thick bright blue ribbon beside a distinctly thinner violet ribbon, black space, bold clean colors
5. Clue two: your eyes respond only weakly to violet. *[Clue 2: Your Eyes]* (cutaway) Inside the retina, a magnified landscape of tall rounded cone cells like a soft coral forest, blue light drops making some cells glow brightly, violet light drops leaving only a faint shimmer, warm pink background
6. Your eyes and brain read that whole scattered mix as blue. *[The Final Mix]* (cutaway) Many flowing streams of light, mostly violet and blue with thinner green, yellow and red strands, swirling together into one large glowing pale sky-blue orb, clean white studio space, soft reflections, seen straight on
7. So violet was never missing. It's up there right now, hiding in plain sight. *[Hiding In Plain Sight]* (cutaway) High aerial view over endless rows of violet lavender stretching to distant hills beneath a huge clear blue sky, golden late sunlight, long soft shadows, vivid clean illustrated colors, horizon slightly above center

**runaway-sock: Operation Spin Cycle**

1. Ninety seconds until spin. I'm getting OUT. *[ESCAPE: 90 SECONDS]* (close) Inside a shiny steel washing machine drum, a rolled blue towel in shallow soapy water, a round glass door glowing behind, dramatic side light, colorful clean cartoon style, secret mission mood
2. Obstacle one: the zipper. It has teeth, and it skipped breakfast. *[THE ZIPPER BEAST]* (cutaway) A huge silver zipper on a purple jacket, gaping open like jaws with big shiny metal teeth, rising from foamy water inside a steel washer drum, low angle, menacing colorful cartoon lighting
3. Not today, Chompy! Behold my legendary wet noodle dodge! *[NOODLE DODGE!]* (medium) A narrow canyon between towering wet blue jeans and a green hooded jacket with a big open metal zipper, splashing suds, bright dramatic light, colorful clean cartoon style
4. Now I surf this soap bubble straight to the door. Nobody tell physics! *[BUBBLE SURFING]* (wide) A wide view inside a giant steel washer drum, one enormous rainbow soap bubble riding a foamy blue wave toward a round glass door, colorful clothes bobbing around, bright adventurous light
5. Uh-oh. The drum's speeding up. Everything's going sideways, including my stripes! *[SPIN CAME EARLY!]* (cutaway) Head-on view into a steel washing machine drum full of bright shirts, towels and pants swirling in a circle with water and foam, motion streaks, tense red-orange light, clean cartoon style
6. For every sock who never came home... I LEAP! *[LEAP OF FAITH]* (wide) A sunny mint-green laundry room, a washing machine with its round door swung open spilling foam, a tall open dryer beside it, a wicker basket below, heroic golden light, wide low view
7. I made it! Freedom! It's warm. It's cozy. It's... round? *[FREEDOM?]* (close) A cozy curved metal drum with many small holes, a soft pile of fluffy yellow and pink towels, warm orange glow from the back, calm and snug, colorful clean cartoon style
8. NOOO! The dryer! Fine. Operation Tumble begins in ninety seconds. *[SEQUEL: OPERATION TUMBLE]* (medium) View from inside a clothes dryer toward its closed round glass door, curved metal walls, colorful towels and shirts tumbling in the air, hot orange light, dramatic cliffhanger mood, clean cartoon style

**hindi-moon: चाँद घूमता है या नहीं?**

1. चाँद हमेशा एक ही चेहरा दिखाता है। तो क्या वो घूमता नहीं? *[चाँद घूमता ही नहीं?]* (close) A rooftop terrace at night under a deep blue sky, a huge bright full moon with clear grey craters hanging close behind, colorful potted plants along the edge, soft silver light, clean cartoon style, curious mood.
2. चलो, चाँद के सामने वाले हिस्से पर लाल झंडा लगाते हैं। *[लाल झंडा = सामने वाला हिस्सा]* (medium) A bright colorful science workshop with a teal wall and wooden table, a large grey cratered moon model with a small bright red flag stuck in its side, beside a blue and green globe, warm cheerful light.
3. अगर चाँद बिल्कुल न घूमे, तो आधे चक्कर बाद झंडा धरती से उलटी तरफ़ होगा! *[अगर घुमाव ज़ीरो हो]* (cutaway) Top-down view in dark navy space, a large blue Earth in the center, a glowing yellow circular orbit ring, a grey moon on the left of the ring with a big red flag pointing right toward Earth, clean colorful diagram style.
4. तब तो हमें उसकी पीठ भी दिखती। पर ऐसा होता नहीं! *[पीछे का हिस्सा दिखता?]* (wide) A wide grassy hilltop at twilight with an orange and violet sky, a large brass telescope on a tripod pointing up at a big cratered full moon, tiny colorful flowers, crisp clean cartoon style, surprising mood.
5. असल में चाँद घूमता है! धरती का एक चक्कर, और खुद का भी ठीक एक घुमाव, करीब सत्ताईस दिन में। *[1 चक्कर = 1 घुमाव]* (cutaway) Angled overhead view in rich purple starry space, a large blue Earth in the middle, a white dotted circular path around it, a big grey cratered moon on the path with a red flag pointing straight at Earth.
6. धरती के गुरुत्वाकर्षण ने चाँद का घूमना धीमा करके ये तालमेल बैठाया। इसे कहते हैं, टाइडल लॉकिंग! *[टाइडल लॉकिंग]* (medium) Inside a cozy round space observatory with a huge window showing blue Earth and the grey moon, a golden glowing arc of light stretching between them, mint green walls, bright clean cartoon style.
7. यानी चाँद घूमता तो है, बस हमसे मुँह कभी नहीं फेरता! *[एक ही चेहरा, हमेशा!]* (close) A calm lakeside at night with a glowing full moon low in an indigo sky, its bright reflection on still water, a few yellow fireflies and pink lotus flowers, warm dreamy light.

**own-inflation: The Melting Money**

1. Your money is melting, and you can't see it. *[Your money is melting]* (medium) A bright yellow kitchen counter in hot afternoon sunlight, with a tall stack of plain gold coins softening like butter and spreading into a shiny golden puddle, warm and urgent mood.
2. Last year, a hundred bought a full basket. *[Last year: full basket]* (wide) A cheerful outdoor market square with striped awnings and cobblestones, one huge wicker basket in the middle overflowing with bread, apples, carrots, cheese and leafy greens, soft golden morning light.
3. This year, the same hundred leaves the basket half empty. *[This year: half empty]* (cutaway) Close view from above of a large wicker basket on a pale blue wooden table, half of it bare, holding only one small loaf, one apple and two carrots, cool flat light.
4. Nobody took a single coin from your pocket. *[No pickpocket here]* (close) A cozy entry hallway with a coral wall, a wooden coat rack holding a deep blue coat with a large pocket, gold coins peeking safely from it, gentle lamp light.
5. The prices simply walked away without you. *[Prices walked away]* (cutaway) A winding dirt path climbing a green hill under a wide blue sky, a line of large blank red price tags with tiny legs marching uphill away from the viewer, bright clear daylight.
6. That slow, silent leak is called inflation. *[It's called inflation]* (medium) A quiet purple workshop at dusk with a wooden workbench, a big glass jar of plain gold coins with a thin crack, golden drops leaking into a small puddle, one focused warm spotlight.

**own-notes: The First Farmers**

1. This farmer has been working for fifty million years. *[50 million years farming]* (medium) A thick mossy tree root in a sunny tropical forest, one large reddish-brown leafcutter ant in the foreground carrying a huge green leaf piece upright across it, soft golden morning light, blurred ferns behind.
2. Leafcutter ants don't eat the leaves they cut. *[Leaves aren't dinner]* (cutaway) Seen from high above, a long winding line of reddish-brown leafcutter ants marching across a dark forest floor, each holding a bright green leaf piece overhead, crisp daylight, scattered twigs and small stones around the trail.
3. They feed them to a fungus garden underground. *[An underground fungus garden]* (wide) A clean cutaway slice through rich brown earth below a forest floor, several round chambers filled with pale spongy fungus, narrow tunnels linking them, small ants carrying green leaf bits inside, warm amber glow.
4. Then they eat the fungus. We were not the first to farm. *[Farmers before us]* (close) Inside one cozy underground chamber, a large mound of pale spongy fungus with tiny white knobs, a few reddish-brown ants nibbling at it, curved earthen walls, soft warm light from one side.

</details>
