# Ladeira — instruções para agentes

As instruções superiores e o pedido vigente do usuário prevalecem sobre este arquivo. Preserve o trabalho de outros agentes. Não crie endereço, projeto, ambiente, banco ou outro recurso externo sem autorização explícita. Trabalhe localmente; não publique nem faça commit sem autorização.

## Objetivo e continuidade

Evoluir o Ladeira, jogo de downhill para navegador, rumo ao máximo realismo visual possível, com atenção à jogabilidade e ao desempenho em celulares. Referências de ambição visual incluem Bodycam, Forza, GTA 6 e Flight Simulator; equivalência não foi comprovada nem é garantida. Não invente resultados, imagens de referência, medições ou aprovações. Sem evidência, registre `REVIEW_REQUIRED`.

A cópia jogável aprovada fica em `game/`; o original baixado é `~/Downloads/Ladeira.zip`. Não sobrescreva o ZIP. Preserve a versão jogável e faça backup antes de sobrescrever arquivos. Consulte `progress.json` para estado e evidências atuais, reconhecendo que podem mudar entre sessões; confira os arquivos antes de agir.

## Retomada local

Os arquivos e pareceres atuais prevalecem sobre o resumo histórico abaixo. Confira o estado dos processos antes de retomar. Servidor e monitor são temporários. Na raiz `~/Ladeira-work`, inicie apenas o que estiver ausente, em terminais separados.

```bash
python3 tools/servidor.py --port 8765
python3 tools/monitor.py
```

Abra [o painel](http://localhost:8765/dashboard/) e confira se o botão de jogar carrega [a versão integrada](http://localhost:8765/game/). O coordenador atualiza manualmente `progress.json` a cada ciclo, incluindo agentes, pareceres, candidatas, evidências e limitações. Encerre os estados de atividade quando o trabalho parar. O monitor atualiza `live.json` automaticamente a partir dos arquivos locais. Mudanças em disco não provam que um agente está ativo nem que uma candidata foi aprovada.

Mantenha a linha do tempo em `progress.json`, lista `integrations`. Para cada melhoria integrada, preserve os registros anteriores e acrescente título, descrição, data com fuso, estado `INTEGRADO` e capturas comparáveis em `before` e `after`, com caminhos relativos ao painel. O painel exibe entradas com estado `APROVADO` ou `INTEGRADO`. Registre tentativas inconclusivas em `reviews`.

## Fluxo de trabalho e julgamento

1. Atribua a cada agente uma responsabilidade clara e arquivos exclusivos. As candidatas ficam em cópias isoladas sob `candidates/`, sem alterar `game/` nem outras candidatas. A arquitetura atual já separa `src/world/`, `src/fx/` e `src/lens/`; preserve seus contratos. Refatore apenas quando necessário para as melhorias e sem mudanças fora do escopo.
2. Antes de alterar, defina hipótese, lacuna e evidência desejada. Use o estado real primeiro e mudanças verificáveis. A baseline é a melhor versão integrada, não uma candidata ainda não julgada.
3. Um julgador independente compara cada candidata à baseline e, quando disponíveis, às fotos reais de referência. Use posição, ângulo, resolução, configuração e condições equivalentes. Examine capturas e movimento quando pertinente; registre FPS e hardware ao alegar desempenho. Sem evidência suficiente, mantenha `REVIEW_REQUIRED`, sem integrar. Descarte candidatas piores da integração e forneça feedback específico; preserve evidências e histórico.
4. Um integrador aplica somente alterações aprovadas, com backup e sem desfazer trabalho alheio; verifica o resultado combinado, jogabilidade, erros e desempenho pertinente. Após integrar, o juiz avalia a cena total. Só promova como melhor versão se a integração também tiver evidência favorável; caso contrário restaure o backup.
5. Após três tentativas consecutivas de um agente ou frente sem melhoria aprovada, um julgador estratégico independente analisa a causa e decide se convém mudar foco, método ou potência do modelo. Registre decisão e motivo no painel. Não troque modelo automaticamente nem repita testes sem resolver a lacuna. Se um mesmo problema de depuração falhar três vezes, pare essa depuração e relate o resultado.
6. Continue autonomamente dentro do escopo autorizado, usando modelos e chamadas proporcionais à necessidade. Não espere aprovação para ações reversíveis autorizadas; pergunte apenas diante de bloqueio humano real ou ação fora da autorização. Não afirme conclusão enquanto houver trabalho necessário pendente.

## Controles móveis

Em 28/12/2026 às 14h17 (−03), o integrador incorporou os controles em `game/` e o juiz aprovou a versão combinada. Backup em `backups/controles-antes/`. Compare `comparacoes/controles-antes.png` e `comparacoes/controles-depois.png`. O direcional antes só aparecia ao toque e agora permanece visível e translúcido. O guia aparece no início e na pausa. Preserve o limite de um direcional, até três botões de ação, Start e Menu, com multitoque e teclado.

**PASS no Chromium com eventos sintéticos** para quatro toques simultâneos, cancelamento, pausa, Start, guia e teclado. **REVIEW_REQUIRED em aparelho físico** para layout, ergonomia e interação real. Julgue futuras alterações em cópia isolada. Candidatas antigas podem não incluir os controles integrados. Compare o diff com `game/` e transfira apenas as mudanças aprovadas.

Em 30/12/2026, a pedido de Thiago, os controles móveis foram ampliados:

- Direção por direcional, setas ou inclinação do aparelho (`src/core/tilt.js`), escolhida antes da primeira descida e na tela Controles (`src/game/controls.js`). Sem sinal do sensor, o jogo volta ao direcional. O sensor exige https. No artefato publicado, exige também a capacidade `motion`, e não funciona dentro do aplicativo do Claude.
- Assistência em três níveis (`set.assist`: 2 Máxima, 1 Média, 0 Desligada; `null` usa 2 no toque e 1 no PC). O nível 1 mantém o comportamento anterior.
- No toque, Pulo no ar faz a maior manobra que cabe antes do pouso; depois de uma queda, antecipa o retorno.

Descidas simuladas sem comando do jogador: nível 1, 8 quedas em 110 s; nível 2, nenhuma em 82 s. Toques, setas, inclinação e telas em pé e deitado passaram no Chromium com eventos sintéticos. **REVIEW_REQUIRED em aparelho físico.**

## Histórico visual de 28/12/2026

- `cenario`, `chao`, `camera`, `fachadas`, `luz_piso` e `poeira` ficaram em `REVIEW_REQUIRED`. As capturas a 95 m não demonstraram melhora conclusiva. Mesmo sem pós-processamento e partículas, a sombra dificultou avaliar o piso. O juiz estratégico recomendou priorizar legibilidade da trajetória e poeira, sem aumentar a potência do modelo. Compare sequências com aleatoriedade controlada e procure um trecho iluminado.
- `pbr_real` também ficou em `REVIEW_REQUIRED`. O tijolo Bricks053 da ambientCG (CC0, procedência em `candidates/pbr_real/pbr-source.json`) substitui a camada 0 dos arquivos de cor e normais com rugosidade em 512 e 1024. Aos 95 m a diferença foi insuficiente e aos 120 m mudou a escala sem ganho comprovado. Faltaram vídeo e referência fotográfica verificável.
- `hdr_urbano` recebeu `REVIEW_REQUIRED`. O juiz observou brilho melhor no metal, perda de contraste na janela e bicicleta clara demais. Faltaram vídeo e medições de FPS. Mantenha a candidata isolada. A candidata usa Urban Street 04 de Andreas Mischok, Poly Haven, CC0, em `candidates/hdr_urbano/assets/world/ambiente.hdr.json`. Confira se `src/world/sky.js` carregou o HDR sem recorrer a `env.png`. Compare `comparacoes/hdr_urbano-95-fixo.png` com `comparacoes/baseline-95-fixo.png` e verifique a coerência com a luz pré-calculada. Consulte o parecer mais recente antes de prosseguir.

## Técnicas e prioridades visuais

Priorize geometria, escala, materiais, iluminação e câmera visíveis da bicicleta. Compare um trecho representativo antes de espalhar alterações pelo percurso. A qualidade deve vir da cena e das referências, não de acumular filtros.

- **Geometria:** degraus, quinas, beirais, fachadas, telhas, portas, fios e objetos próximos com silhuetas e sombras coerentes; reaproveitamento modular e níveis de detalhe para a distância.
- **PBR:** texturas de cor, normais, rugosidade, oclusão e, quando útil, altura; escala e espaços de cor corretos. Variar concreto, madeira, tijolo, pintura, chapa, borracha e vegetação segundo materiais reais.
- **Detalhe de superfície:** ruído procedural coerente, máscaras de desgaste e umidade, decals, atlas de acabamentos e variação contra repetição. Janelas com interiores aparentes; paralaxe/POM apenas onde o resultado e o custo justificarem.
- **Luz:** céu e iluminação ambiental coerentes com sol e sombras; testar HDRI real, iluminação indireta e oclusão pré-calculadas, sombras de contato e perspectiva aérea. Evitar oclusão duplicada e sombras instáveis.
- **Atmosfera:** céu fotográfico/HDRI, névoa de distância e eventual espalhamento atmosférico mais completo. Raios ou luz volumétrica apenas onde visíveis e adequados ao orçamento.
- **Chão e vegetação:** mistura de solo e plantas, decalques, densidade por distância, vento consistente, sombras de contato e translucência discreta de folhas. Reservar geometria detalhada para o primeiro plano.
- **Partículas GPU:** evoluir poeira existente, folhas e partículas ambientais com emissão ligada à superfície e ao movimento, iluminação coerente e interseção suave; evitar obstruir a trajetória e excesso de transparências.
- **Câmera e acabamento:** câmera de ação e movimento corporal calibrados por referência; exposição, curva de tons, cor, antisserrilhado, nitidez, desfoque de movimento e rolling shutter conforme evidência. Bloom, flare, vinheta, grão e aberração discretos; preservar legibilidade da pista.
- **Água e clima:** chuva, poças guiadas pelo relevo, Fresnel, micro-ondulações, spray, reflexos e superfícies molhadas apenas se fizerem sentido na cena. Em pista molhada, coordenar material, aderência, som e spray sem usar marcas de carro para a bicicleta. Reflexo planar, SSR e volumetria exigem teste de custo e artefatos. Mar, ondas e espuma só se houver água relevante.
- **Desempenho:** LOD, instanciamento, texturas e resolução adequadas, carregamento por trecho e perfis de qualidade. Medir a mudança no dispositivo alvo antes de afirmar FPS ou ganho.

O renderer atual é Three.js com **WebGL**, shaders e pós-processamento próprios. WebGPU pode ser considerado em etapa posterior; antes de migrar, verificar compatibilidade, custo de adaptação e benefício comprovável. O jogo já possui normais, rugosidade, iluminação pré-calculada, partículas, névoa e pós-processamento; refine e teste antes de duplicar recursos.

## Arquivos e ferramentas

- `game/`: versão jogável; `candidates/`: candidatas isoladas; `comparacoes/`: capturas; `dashboard/`: acompanhamento; `progress.json`: estado registrado.
- `tools/servidor.py`: servidor local; `tools/candidatas.py`: gestão de cópias e pareceres; `tools/avaliacao.py`: registro de avaliações; `tools/escalonamento.py`: auxílio à revisão estratégica. Consulte `--help`; ferramentas não aprovam nem integram sozinhas.
- Cadernos em `~/Downloads/`: `Particulas-Ambiente.pdf`, `Camera-Acabamento (1).pdf`, `Agua-Movimento.pdf`, `Fachada-Velocidade.pdf`, `Chao-Vivo (1).pdf`, `Ceu-Chuva (1).pdf`. Consulte também suas limitações e condições de aplicação. A leitura textual integral dos seis cadernos foi concluída; as ilustrações não foram examinadas individualmente, e há sobreposição de palavras na extração de Água. Os custos dos cadernos são estimativas, não medições do jogo.
- O benchmark existente em `game/src/perf/bench.js` e as capturas por posição no jogo podem apoiar verificações; registre configurações e limitações. As fotos reais mencionadas na conversa ainda não foram localizadas com evidência na pasta do jogo.

## Luz, reflexos, público e mato (30/12/2026)

- `tools/luz/`: recalcula, fora do jogo, a luz por vértice de `geo0–4.bin.json` e a tabela de reflexos locais `reflexos.png` (compilar `luz.c`; uso: `node bake.mjs <game/assets/world/> [raios]`, com as dependências em `NODE_DEPS`). Rode uma única vez a partir dos arquivos originais do commit `adf8237`: o nível geral é normalizado pelo existente, e repetir sobre o resultado acumula erro. Brilho geral, exposição e cor do sol ficam como estavam.
- `tools/publico/`: `pack.mjs` converte pessoas GLB em malhas leves com poses (`gente*`), `place.mjs` distribui público e tufos de mato (`publico.json`, `mato.bin.json`); rode-o depois de `tools/luz`.
- No jogo: `src/world/probes.js` (reflexos e luz do beco), `farshadow.js` (sombra distante), `grass.js`, `crowd.js`, `hills.js` (encostas vizinhas). Quantidades e alcances variam por nível de qualidade.
- Pessoas geradas com o ara3d (código MIT; corpos MakeHuman CC0; movimentos CMU mocap).
