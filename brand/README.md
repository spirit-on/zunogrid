# Marca

## `zunogrid/` — marca do Zunogrid

Simples e chapada, no espírito de marcas como a do Odoo (o nome é o logo), mas com desenho próprio.

- `logo.svg` — o logo: "zunogrid" em letras minúsculas monolinha **desenhadas à mão** (não é fonte: traço 10,
  pontas redondas, altura-x 40), roxo, com o ponto do "i" dourado. `logo-branco.svg` para fundos escuros;
  `logo.png` para documentos e apresentações.
- `isotipo.svg` — o ícone (favicon, tela inicial, espaços pequenos): o "z" do logo em branco num quadrado roxo,
  com o ponto dourado no canto. `isotipo-512.png` e `isotipo-32.png` são as exportações; `isotipo-180.png` é quadrado cheio (o iPhone arredonda sozinho e pintaria de preto um canto transparente).

No app: `Logo` e `Isotype` em `apps/web/src/components/Isotype.tsx` (o Vite embute o `isotipo.svg` como favicon).
Ao mudar um desenho, mude o SVG daqui e o componente.

| Cor     | Hex       | Onde                                                          |
| ------- | --------- | ------------------------------------------------------------- |
| Roxo    | `#6a2bbd` | logo e fundo do isotipo (no tema escuro do app, logo `#ae8ae4`) |
| Dourado | `#ffc21a` | o ponto do "i" e o ponto do isotipo                           |
| Roxo profundo | `#2f0f5c` | fundo do painel da marca no login                      |

Tipografia do sistema: **IBM Plex Sans**.

## `arquivo/` — marcas antigas (referência, não usadas)

- `smarthub-rede-s/` — isotipo "S" em rede, da fase em que o sistema se chamava Smarthub (vetorizado de uma arte
  do time em 2026-11-27).
- `zunogrid-z-grade/` — primeira proposta do Zunogrid: um "Z" sobre uma grade de nós (trocada por algo mais simples).

## `spiriton/` — isotipo da Spiriton (referência, não usado no app)

Extraído de https://spiriton.com.br/ em 2026-11-25. Guardado à parte por enquanto.

- `isotipo-180.png` — `apple-touch-icon.png` do site (180×180, fundo branco). Maior resolução disponível.
- `isotipo-86x80.webp`, `isotipo-43x40.webp` — isotipo do cabeçalho do site (fundo transparente).
- `favicon-32.png` — favicon do site.

O site só publica versões raster. Para um vetor (SVG), é preciso pedir o arquivo original a quem criou a marca.

Cores do site (`BaseLayout.css`): brand `#5b1fa6`, brand-deep `#2f0f5c`, brand-soft `#f3eefb`, ink `#1c1530`,
muted `#5d5670`, line `#e4e0ec`, paper `#f7f6fa`.
