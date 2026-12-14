# _arquivado

Arquivos sem uso no app, guardados em vez de apagados (regra do Leo). Ficam
fora do `tsc` (`tsconfig.json` → `exclude`) e do build (o Vite só segue imports).

- `bun.lock`: o projeto usa npm (`package-lock.json`).
- `metadata.json`, `assets/.aistudio/`: sobras do Google AI Studio.
- `src/components/AuthPages.tsx`, `SushiLoversSubscriptionModal.tsx`: telas antigas que nenhum arquivo importa.

Movidos na tarefa 002-limpeza-rapida (2026-12-14).
