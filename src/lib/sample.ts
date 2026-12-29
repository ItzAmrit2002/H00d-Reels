import type { Scene } from "./types";

// A finished example, written and drawn for this app, so the video pipeline can be tried without a Claude key.
const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`;
const O = `stroke="#14141b" stroke-width="13"`;

const cone = (mouth: string) => svg(`
<path d="M232 470 L222 560 M368 470 L378 560" fill="none" stroke="#14141b" stroke-width="22"/>
<path d="M190 566 H240 M360 566 H410" fill="none" stroke="#14141b" stroke-width="30"/>
<path d="M190 330 C120 340 96 290 88 240 M410 330 C480 340 504 290 512 240" fill="none" stroke="#14141b" stroke-width="20"/>
<circle cx="86" cy="230" r="24" fill="#fff" ${O}/><circle cx="514" cy="230" r="24" fill="#fff" ${O}/>
<rect x="100" y="430" width="400" height="58" rx="22" fill="#e2500f" ${O}/>
<path d="M262 92 Q300 62 338 92 L446 434 H154 Z" fill="#ff6b1a" ${O}/>
<path d="M338 92 L446 434 H380 L306 78 Q326 78 338 92 Z" fill="#d94e08"/>
<path d="M192 314 L176 366 H424 L408 314 Z" fill="#fff" ${O}/>
<path d="M262 92 Q300 62 338 92 L446 434 H154 Z" fill="none" ${O}/>
<path d="M214 118 Q300 70 386 118 L372 78 Q300 14 228 78 Z" fill="#24346e" ${O}/>
<path d="M196 122 Q300 84 404 122 Q300 150 196 122 Z" fill="#141d42" ${O}/>
<path d="M300 34 l9 18 20 3 -15 14 4 20 -18 -10 -18 10 4 -20 -15 -14 20 -3 Z" fill="#ffd21f" stroke="#14141b" stroke-width="6"/>
<ellipse cx="262" cy="200" rx="36" ry="42" fill="#fff" ${O}/><ellipse cx="340" cy="200" rx="36" ry="42" fill="#fff" ${O}/>
<circle cx="272" cy="208" r="15" fill="#14141b"/><circle cx="330" cy="208" r="15" fill="#14141b"/>
<path d="M222 156 L292 172 M380 156 L312 172" fill="none" stroke="#14141b" stroke-width="15"/>
${mouth}`);

const closed = cone(`<path d="M262 276 Q300 264 338 276" fill="none" ${O}/>`);
const open = cone(`<ellipse cx="300" cy="278" rx="42" ry="30" fill="#5c0f1c" ${O}/><path d="M272 292 Q300 278 328 292 Q300 312 272 292 Z" fill="#ff7d8c"/>`);

const moonBody = `<circle cx="300" cy="300" r="238" fill="#ffe89a" ${O}/>
<path d="M430 101 A238 238 0 0 1 300 538 A238 238 0 0 1 180 505 A260 260 0 0 0 430 101 Z" fill="#e8c65c"/>
<circle cx="176" cy="212" r="38" fill="#e8c65c" stroke="#14141b" stroke-width="8"/><circle cx="404" cy="424" r="48" fill="#cfa93f" stroke="#14141b" stroke-width="8"/><circle cx="246" cy="452" r="22" fill="#e8c65c" stroke="#14141b" stroke-width="8"/>
<circle cx="300" cy="300" r="238" fill="none" ${O}/>`;
const moon = svg(moonBody);
const sadMoon = svg(`${moonBody}
<ellipse cx="236" cy="286" rx="30" ry="38" fill="#fff" ${O}/><ellipse cx="366" cy="286" rx="30" ry="38" fill="#fff" ${O}/>
<circle cx="240" cy="298" r="14" fill="#14141b"/><circle cx="362" cy="298" r="14" fill="#14141b"/>
<path d="M252 392 Q300 352 350 392" fill="none" ${O}/><path d="M212 340 Q190 382 212 396 Q236 384 212 340 Z" fill="#5cc8ff" stroke="#14141b" stroke-width="8"/>
<path d="M330 40 L520 78 L486 236 L296 198 Z" fill="#fff" ${O}/><path d="M346 92 L486 120 M338 130 L478 158" fill="none" stroke="#e2352b" stroke-width="13"/><path d="M330 168 L400 182" fill="none" stroke="#14141b" stroke-width="10"/>`);
const ticket = svg(`<path d="M130 60 H470 V520 L430 490 L386 530 L342 490 L300 530 L256 490 L212 530 L170 490 L130 520 Z" fill="#fff" ${O}/>
<path d="M400 60 H470 V520 L430 490 L400 516 Z" fill="#d9deea"/><path d="M130 60 H470 V520 L430 490 L386 530 L342 490 L300 530 L256 490 L212 530 L170 490 L130 520 Z" fill="none" ${O}/>
<rect x="130" y="60" width="340" height="86" fill="#e2352b" ${O}/><circle cx="300" cy="103" r="20" fill="#fff" stroke="#14141b" stroke-width="8"/>
<path d="M180 200 H420 M180 252 H420 M180 304 H340" fill="none" stroke="#14141b" stroke-width="16"/>
<path d="M190 420 Q220 350 244 410 T300 400 T356 410 T412 380" fill="none" stroke="#2c5cff" stroke-width="13"/>`);
const phone = svg(`<path d="M70 470 Q120 380 200 430 T340 430 T470 430 T560 400 V560 H40 V500 Z" fill="#2a9df4" ${O}/>
<path d="M56 520 Q130 470 200 510 T340 510 T470 510 T556 490" fill="none" stroke="#c7ecff" stroke-width="13"/>
<rect x="180" y="50" width="240" height="410" rx="42" fill="#24262f" ${O}/><rect x="204" y="98" width="192" height="300" rx="10" fill="#8ce0ff" stroke="#14141b" stroke-width="8"/>
<path d="M204 300 Q250 250 300 300 T396 300 V398 H204 Z" fill="#2a9df4"/><circle cx="262" cy="190" r="17" fill="#14141b"/><circle cx="338" cy="190" r="17" fill="#14141b"/><ellipse cx="300" cy="250" rx="24" ry="30" fill="#5c0f1c" stroke="#14141b" stroke-width="8"/>
<circle cx="300" cy="430" r="14" fill="#8a8fa3"/>
<path d="M120 130 Q90 200 120 270 M76 100 Q30 200 76 300 M480 130 Q510 200 480 270 M524 100 Q570 200 524 300" fill="none" stroke="#14141b" stroke-width="15"/>`);
const tape = svg(`<path d="M250 380 H570 V470 H250 Z" fill="#ffe100" ${O}/><path d="M300 380 V424 M350 380 V412 M400 380 V424 M450 380 V412 M500 380 V424" fill="none" stroke="#14141b" stroke-width="11"/><path d="M570 366 V490" stroke="#14141b" stroke-width="24"/>
<path d="M60 250 Q60 110 200 110 H270 Q390 110 390 230 V470 H60 Z" fill="#ff3d7f" ${O}/><path d="M330 130 Q390 160 390 230 V470 H320 Z" fill="#c81f5b"/><path d="M60 250 Q60 110 200 110 H270 Q390 110 390 230 V470 H60 Z" fill="none" ${O}/>
<circle cx="214" cy="282" r="94" fill="#fff" ${O}/><circle cx="214" cy="282" r="38" fill="#ff3d7f" ${O}/>`);

type SampleScene = Omit<Scene, "id" | "reel_id" | "position" | "picture_file" | "cast_id">;
const scene = (narration: string, on_screen_text: string, look: Pick<Scene, "layout" | "motion" | "background" | "color_a" | "color_b">, prop_brief: string, prop_svg: string): SampleScene =>
  ({ narration, on_screen_text, ...look, prop_brief, prop_svg });

export const SAMPLE = {
  title: "Traffic cone guards the moon",
  character_brief: "Officer Plonk, an orange traffic cone with thin legs, white gloves, a tiny navy police cap and permanently furious eyebrows",
  character_svg: closed,
  character_talk_svg: open,
  caption: "He takes parking very seriously. Would you appeal the ticket?",
  hashtags: ["animation", "absurdhumor", "originalcharacter"],
  scenes: [
    scene("This traffic cone just got hired to guard the moon.", "New job", { layout: "character_big", motion: "bounce", background: "sunburst", color_a: "#4b2bd6", color_b: "#6a45ff" }, "a big yellow moon", moon),
    scene("Day one. Nobody has ever parked here. He writes a ticket anyway.", "Day one", { layout: "prop_big", motion: "spin_in", background: "checker", color_a: "#00c2a8", color_b: "#00a891" }, "a parking ticket", ticket),
    scene("Day two. He fines the moon for sitting in space without a permit.", "No permit", { layout: "character_in_corner", motion: "shake", background: "speed_lines", color_a: "#ff3d6e", color_b: "#ff7a9c" }, "a sad moon holding a ticket", sadMoon),
    scene("Day three. The ocean calls. It says, please, we need our tides back.", "The ocean called", { layout: "side_by_side", motion: "float", background: "waves", color_a: "#0b4fd6", color_b: "#1b6bff" }, "a wet phone ringing in the sea", phone),
    scene("So he moves the moon four inches to the left. And gives himself a ticket.", "Four inches", { layout: "side_by_side", motion: "slide", background: "dots", color_a: "#8a2be2", color_b: "#a64dff" }, "a pink tape measure", tape),
  ],
};
