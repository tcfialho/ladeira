// Achievements, missions, gear, levels. Everything reads the same two objects: `t` (lifetime totals) and `r` (this run).
export const MEDALS = ['', 'bronze', 'prata', 'ouro', 'lenda'];
export const freshTotals = () => ({ runs: 0, finishes: 0, crashes: 0, metres: 0, air: 0, bestAir: 0, topSpeed: 0, jumps: 0, tricks: 0, flip: 0, whip: 0, bar: 0, nohands: 0, near: 0, skids: 0, stairs: 0, manual: 0, bestManual: 0, bestCombo: 0, bestScore: 0, bestLine: 0, clean: 0, boost: 0, missions: 0, streak: 0, medalTime: 0, medalStyle: 0, noCrash: 0, noBrake: 0, level: 1, drop: 0, variety: 0, pb: 0, days: 0, night: 0 });
export const freshRun = () => ({ air: 0, bestAir: 0, topSpeed: 0, jumps: 0, tricks: 0, flip: 0, whip: 0, bar: 0, nohands: 0, near: 0, skids: 0, stairs: 0, manual: 0, bestManual: 0, bestCombo: 0, bestLine: 0, clean: 0, crashes: 0, boost: 0, brakeTime: 0, score: 0, time: 0, metres: 0, drop: 0, finished: 0, medalTime: 0, medalStyle: 0, noCrash: 0 });

const A = (id, name, text, stat, goal, xp, group) => ({ id, name, text, stat, goal, xp: Math.round(xp / 20) * 10, group });
export const ACHIEVEMENTS = [
  A('first', 'Primeira ladeira', 'Termine uma descida', 'finishes', 1, 100, 'Corrida'),
  A('fin10', 'Morador do morro', 'Termine 10 descidas', 'finishes', 10, 300, 'Corrida'),
  A('fin50', 'Cria da ladeira', 'Termine 50 descidas', 'finishes', 50, 1000, 'Corrida'),
  A('mb', 'No pódio', 'Ganhe medalha de bronze no tempo', 'medalTime', 1, 150, 'Corrida'),
  A('ms', 'Vice é o primeiro que perde', 'Ganhe prata no tempo', 'medalTime', 2, 300, 'Corrida'),
  A('mg', 'Ouro no asfalto', 'Ganhe ouro no tempo', 'medalTime', 3, 600, 'Corrida'),
  A('ml', 'Lenda do morro', 'Bata o tempo de lenda', 'medalTime', 4, 1500, 'Corrida'),
  A('nocrash', 'Inteiro lá embaixo', 'Termine sem cair', 'noCrash', 1, 250, 'Corrida'),
  A('nocrash10', 'Pneu grudado', 'Termine 10 descidas sem cair', 'noCrash', 10, 900, 'Corrida'),
  A('nobrake', 'Freio pra quê', 'Termine freando menos de 2 segundos', 'noBrake', 1, 700, 'Corrida'),
  A('pb5', 'Sempre mais rápido', 'Melhore seu recorde 5 vezes', 'pb', 5, 400, 'Corrida'),
  A('km10', 'Dez quilômetros', 'Desça 10 km no total', 'metres', 10000, 300, 'Corrida'),
  A('km100', 'Cem quilômetros', 'Desça 100 km no total', 'metres', 100000, 1500, 'Corrida'),
  A('v50', 'Cinquentinha', 'Passe de 50 km/h', 'topSpeed', 50, 100, 'Velocidade'),
  A('v60', 'Vento na cara', 'Passe de 60 km/h', 'topSpeed', 60, 300, 'Velocidade'),
  A('v70', 'Recorde mundial', 'Passe de 70 km/h', 'topSpeed', 70, 900, 'Velocidade'),
  A('boost30', 'Adrenalina pura', 'Use o turbo por 30 segundos no total', 'boost', 30, 250, 'Velocidade'),
  A('air1', 'Decolou', 'Fique 1 segundo no ar', 'bestAir', 1, 100, 'Ar'),
  A('air15', 'Sem pressa de descer', 'Fique 1,5 segundo no ar', 'bestAir', 1.5, 400, 'Ar'),
  A('air2', 'Torre de controle', 'Fique 2 segundos no ar', 'bestAir', 2, 1200, 'Ar'),
  A('air60', 'Um minuto voando', 'Some 60 segundos de ar', 'air', 60, 400, 'Ar'),
  A('drop5', 'Laje a laje', 'Caia 5 metros de altura e siga pedalando', 'drop', 5, 350, 'Ar'),
  A('t1', 'Primeira manobra', 'Acerte uma manobra', 'tricks', 1, 100, 'Manobras'),
  A('t50', 'Repertório', 'Acerte 50 manobras', 'tricks', 50, 500, 'Manobras'),
  A('t250', 'Patrocinado', 'Acerte 250 manobras', 'tricks', 250, 1500, 'Manobras'),
  A('flip1', 'De ponta-cabeça', 'Acerte um mortal pra trás', 'flip', 1, 300, 'Manobras'),
  A('flip25', 'Mundo invertido', 'Acerte 25 mortais', 'flip', 25, 900, 'Manobras'),
  A('whip10', 'Rabo de peixe', 'Acerte 10 tailwhips', 'whip', 10, 400, 'Manobras'),
  A('bar10', 'Volta no volante', 'Acerte 10 barspins', 'bar', 10, 400, 'Manobras'),
  A('nh10', 'Olha, mãe', 'Acerte 10 sem as mãos', 'nohands', 10, 300, 'Manobras'),
  A('var4', 'Pacote completo', 'Acerte as 4 manobras na mesma descida', 'variety', 4, 800, 'Manobras'),
  A('c4', 'Embalado', 'Chegue a combo x4', 'bestCombo', 4, 200, 'Estilo'),
  A('c8', 'Intocável', 'Chegue a combo x8', 'bestCombo', 8, 800, 'Estilo'),
  A('line5', 'Linha de cinema', 'Garanta 5.000 pontos num só combo', 'bestLine', 5000, 400, 'Estilo'),
  A('line20', 'Vídeo do ano', 'Garanta 20.000 pontos num só combo', 'bestLine', 20000, 1500, 'Estilo'),
  A('sg', 'Ouro no estilo', 'Ganhe ouro em estilo', 'medalStyle', 3, 600, 'Estilo'),
  A('near25', 'Raspando a tinta', 'Passe raspando 25 vezes', 'near', 25, 300, 'Estilo'),
  A('near200', 'Tirou tinta', 'Passe raspando 200 vezes', 'near', 200, 1000, 'Estilo'),
  A('skid20', 'Marca no chão', 'Faça 20 derrapadas', 'skids', 20, 300, 'Estilo'),
  A('man4', 'Uma roda basta', 'Segure um manual por 4 segundos', 'bestManual', 4, 500, 'Estilo'),
  A('st20', 'Dona Escadaria', 'Desça 20 lances de escada', 'stairs', 20, 300, 'Estilo'),
  A('clean25', 'Pouso de pluma', 'Faça 25 pousos limpos', 'clean', 25, 400, 'Estilo'),
  A('cr1', 'Batismo', 'Caia pela primeira vez', 'crashes', 1, 50, 'Tombos'),
  A('cr50', 'Osso duro', 'Caia 50 vezes e continue voltando', 'crashes', 50, 400, 'Tombos'),
  A('s3', 'Três dias seguidos', 'Jogue 3 dias seguidos', 'streak', 3, 300, 'Rotina'),
  A('s7', 'Semana na ladeira', 'Jogue 7 dias seguidos', 'streak', 7, 1000, 'Rotina'),
  A('mi10', 'Missão dada', 'Cumpra 10 missões', 'missions', 10, 500, 'Rotina'),
  A('l10', 'Nome conhecido', 'Chegue ao nível 10', 'level', 10, 1000, 'Rotina'),
];

// Mission templates; n picks the difficulty from the player's level.
export const MISSIONS = [
  ['tricks', [3, 5, 8, 12], (n) => `Acerte ${n} manobras numa descida`], ['flip', [1, 2, 3, 4], (n) => (n === 1 ? 'Acerte um mortal pra trás' : `Acerte ${n} mortais numa descida`)],
  ['whip', [1, 2, 3, 4], (n) => (n === 1 ? 'Acerte um tailwhip' : `Acerte ${n} tailwhips numa descida`)], ['bar', [1, 2, 4, 5], (n) => (n === 1 ? 'Acerte um barspin' : `Acerte ${n} barspins numa descida`)],
  ['near', [2, 4, 7, 10], (n) => `Passe raspando ${n} vezes`], ['bestCombo', [3, 4, 6, 8], (n) => `Chegue a combo x${n}`], ['bestLine', [1500, 4000, 9000, 16000], (n) => `Garanta ${n.toLocaleString('pt-BR')} pontos num combo`],
  ['topSpeed', [48, 54, 60, 64], (n) => `Passe de ${n} km/h`], ['air', [3, 5, 8, 11], (n) => `Some ${n} segundos no ar`], ['skids', [2, 4, 6, 8], (n) => `Faça ${n} derrapadas`],
  ['bestManual', [1.5, 2.5, 3.5, 4.5], (n) => `Segure um manual por ${String(n).replace('.', ',')} s`], ['clean', [2, 4, 6, 8], (n) => `Faça ${n} pousos limpos`], ['noCrash', [1, 1, 1, 1], () => 'Termine sem cair'], ['score', [4000, 10000, 22000, 40000], (n) => `Faça ${n.toLocaleString('pt-BR')} pontos`],
];
export const missionTier = (level) => (level < 3 ? 0 : level < 7 ? 1 : level < 13 ? 2 : 3);
export const missionXp = (tier) => [150, 250, 400, 600][tier];

export const xpFor = (level) => 400 + (level - 1) * 260; // from this level to the next
export const GEAR = {
  tyre: { name: 'Pneus', items: [
    { id: 'misto', name: 'Misto', text: 'Equilibrado em qualquer piso', level: 1, tune: {} },
    { id: 'liso', name: 'Semi-liso', text: 'Pedala mais forte, segura menos na curva', level: 3, tune: { accel: 1.16, grip: 0.94 } },
    { id: 'cravo', name: 'Cravudo', text: 'Segura muito na curva, embala menos', level: 6, tune: { grip: 1.12, accel: 0.93 } } ] },
  shock: { name: 'Suspensão', items: [
    { id: 'padrao', name: 'Padrão', text: 'Boa para tudo', level: 1, tune: {} },
    { id: 'firme', name: 'Firme', text: 'Pulo mais alto, pouso menos tolerante', level: 4, tune: { jump: 1.14, tough: 0.93 } },
    { id: 'curso', name: 'Curso longo', text: 'Aguenta queda e batida maiores', level: 8, tune: { tough: 1.2, jump: 0.95 } } ] },
  bar: { name: 'Guidão', items: [
    { id: 'largo', name: 'Largo', text: 'Controle firme', level: 1, tune: {} },
    { id: 'estreito', name: 'Estreito', text: 'Manobra mais rápida, menos aderência', level: 5, tune: { air: 1.16, grip: 0.97 } } ] },
};
export const KIT_LEVEL = { base: 1, saibro: 2, noite: 5, mata: 7, carnaval: 10, ouro: 15 };
