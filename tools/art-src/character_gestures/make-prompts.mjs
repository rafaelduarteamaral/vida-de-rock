// Pedidos ao Codex para os quadros dos gestos entre jogadores, no mesmo formato de
// tools/art-src/character_pet (folha 3×2 de 512 em magenta, célula 1 = idle_0 original).
// Grava {m,f}_{acenar,abracar,dancar}_prompt.txt. Uso: node tools/art-src/character_gestures/make-prompts.mjs
import fs from 'node:fs';
import path from 'node:path';

const DIR = 'tools/art-src/character_gestures';

const head = (s, g) => `Use your image generation tool (image editing with the attached image as input) to produce ONE image, then save it in the current directory as ${s}_${g}.png. Do not modify any other file.

Attached image: ${s}_tpl.png — a 1536x1024 sheet, a 3x2 grid of six 512x512 cells on flat pure magenta #FF00FF. Cell 1 (top-left) already contains a character of our pixel-art game standing, facing right. Cells 2-6 are empty.

Task: keep cell 1 EXACTLY as it is (pixel-identical) and draw the SAME character in cells 2-6 (same face, hair, clothes, colors, proportions, outline thickness and pixel size; chunky retro pixel art, flat colors, dark outline), facing RIGHT, as the frames of an animation. The animation must look natural and alive, with the weight of the body moving (knees, hips, shoulders and head follow the motion), not just one limb moving on a stiff body. The feet stay on exactly the same baseline as in cell 1 in every cell, and the body stays roughly centered on the same x position. The background of every cell stays flat pure magenta #FF00FF: no ground, no shadow, no text, no symbols, no effects. Never use magenta on the character. Both arms keep their original sleeve, cuff and hand colors.
`;

const GESTURES = {
  acenar: `The animation: waving hello to a friend who is in front of the character (to the right). Do NOT draw the friend.
Cell 2: starting the wave: the front arm (the arm on the right side of the body) lifts, elbow bent, hand at chest height; weight shifts slightly to the back leg; friendly smile.
Cell 3: hand raised beside the head, open palm facing forward, fingers apart, elbow at shoulder height; head tilted a little toward the friend; big smile.
Cell 4: wave stroke A: same as cell 3, the forearm and open hand tilted about 20 degrees to the right (toward the friend).
Cell 5: wave stroke B: same as cell 3, the forearm and open hand tilted about 20 degrees to the left; eyes closed in a happy smile.
Cell 6: lowering the arm: hand back at chest height, returning to the side (halfway between cell 2 and cell 1).`,
  abracar: `The animation: hugging a friend of the same height who stands right in front of the character (to the right), touching. Do NOT draw the friend: only this character, with the arms where the friend's body would be.
Cell 2: stepping in to hug: torso leaning slightly forward, both arms opening to the sides at chest height, happy face.
Cell 3: arms wide open in front of the body, reaching forward to embrace, about to close; the front leg one small step forward.
Cell 4: hugging: both arms wrapped forward around an invisible person, forearms roughly horizontal at chest height, about 100 px in front of the chest, hands meeting where the friend's back would be; chin resting forward, eyes closed, gentle smile.
Cell 5: tight squeeze: same as cell 4 but the shoulders raised a little, the torso leaning 8 degrees forward and the arms pulled a bit tighter; eyes closed, happy smile.
Cell 6: letting go: arms opening back to the sides, torso straightening, smile (halfway between cell 3 and cell 1).`,
  dancar: `The animation: dancing happily to the music, a loop of energetic retro dance moves.
Cell 2: step to the right: weight on the front leg, the back leg's knee bent, hips pushed to the right, both arms bent with fists at shoulder height pumping to the beat, head bobbing.
Cell 3: disco point: hips pushed to the left, the front arm pointing straight up diagonally to the upper right, the other hand on the hip, knees slightly bent, big smile.
Cell 4: step to the left: mirror of cell 2's weight (weight on the back leg, hips pushed to the left), arms swinging down and back, shoulders tilted.
Cell 5: little jump: both feet a few pixels above the baseline (this is the ONLY cell where the feet leave the baseline, by about 20 px), both arms up in the air with open hands, eyes closed, mouth open in a happy shout.
Cell 6: finishing pose: legs apart and slightly bent, one hand on the hip, the other arm pointing forward to the right, confident smile, a little wink.`,
};

for (const s of ['m', 'f']) for (const [g, body] of Object.entries(GESTURES)) {
  const file = path.join(DIR, `${s}_${g}_prompt.txt`);
  fs.writeFileSync(file, `${head(s, g)}\n${body}\n`);
  console.log(file);
}
