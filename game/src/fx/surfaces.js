// Per-surface behaviour. Albedos are linear RGB of the loose dust, not of the ground itself.
// dust: how much loose powder there is; grit: chance of throwing stones; tyre: rolling-sound layer
export const SURFACES = {
  dirt:     { dust: 1.00, grit: 1.00, albedo: [0.429, 0.305, 0.202], tyre: 'dirt' },
  concrete: { dust: 0.30, grit: 0.30, albedo: [0.286, 0.254, 0.214], tyre: 'hard' },
  stairs:   { dust: 0.26, grit: 0.22, albedo: [0.286, 0.254, 0.214], tyre: 'hard' },
  asphalt:  { dust: 0.28, grit: 0.35, albedo: [0.270, 0.240, 0.203], tyre: 'hard' },
  wood:     { dust: 0.16, grit: 0.05, albedo: [0.390, 0.319, 0.234], tyre: 'wood' },
  metal:    { dust: 0.07, grit: 0.02, albedo: [0.351, 0.305, 0.254], tyre: 'metal' },
};
export const surfaceOf = (name) => SURFACES[name] || SURFACES.concrete;

export const LIMITS = {
  low:    { puffs: 160, motes: 320,  stones: 28, leaves: 9, blend: false },
  medium: { puffs: 300, motes: 750,  stones: 56, leaves: 40, blend: true },
  high:   { puffs: 560, motes: 1500, stones: 110, leaves: 84, blend: true },
};
