# Gestos entre jogadores: quadros desenhados pelo Codex

Hoje acenar, abraçar e dançar (menu ao clicar em outro jogador na casa) usam os quadros de parado e
andando com movimento por cima (`apps/web/src/scenes/housemates.ts`). Para ficarem naturais, cada
gesto precisa dos próprios quadros, desenhados a partir da arte original, como foi feito com o
carinho no pet (`tools/art-src/character_pet`).

## 1. Gerar as folhas (precisa do Codex com login da OpenAI)

```sh
node tools/art-src/character_gestures/make-templates.mjs   # moldes m_tpl.png e f_tpl.png (idle_0 original na célula 1)
node tools/art-src/character_gestures/make-prompts.mjs     # pedidos {m,f}_{acenar,abracar,dancar}_prompt.txt
sh tools/art-src/character_gestures/run.sh                 # Mac/Linux (no Windows: run.ps1)
```

Saem 6 folhas 1536×1024 (`m_acenar.png`, `f_abracar.png`...), cada uma com 6 quadros de 512 em
fundo magenta. Conferir uma por uma: mesma cara, roupa e cores do quadro 1, pés na mesma linha,
nada de magenta no personagem. Se alguma sair errada, rodar de novo só ela
(`sh run.sh f dancar`).

## 2. Levar para o jogo (próximo passo, a fazer quando as folhas estiverem boas)

1. Recortar os quadros como `tools/build-care-frames.mjs` faz com o carinho, gravando
   `apps/web/public/assets/character/{m,f}/{acenar,abracar,dancar}_{0..5}.png`.
2. Mapas de cor (`tools/build-color-maps.mjs`), para a pele, o cabelo e as roupas escolhidos
   recolorirem os quadros novos, e conferir com o agente validador-cores.
3. Versões carecas e de roupa (`tools/room-hair`, `tools/room-clothes`), como foi feito para o
   carinho (`care_frames.json`), para os cortes de cabelo e peças do criador aparecerem.
4. Em `housemates.ts`, trocar a pose montada por código pelos quadros novos (o movimento de
   aproximar e o balanço continuam, só o desenho do personagem muda).
