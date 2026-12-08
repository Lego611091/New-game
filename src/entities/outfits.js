// Original outfits. Colours are per clothing slot; 'skin' means bare skin.
export const SKIN_TONES = ['#f6d3b3', '#e8b48f', '#c98e64', '#a86c45', '#7d4a2c', '#553220'];

export const OUTFITS = [
  { id: 'recruit', name: 'Recruit', blurb: 'Grey tee, blue jeans. Everyone starts somewhere.',
    shirt: '#8e969e', sleeve: '#8e969e', cuff: 'skin', pants: '#3e5a86', shoes: '#2b2b2b', hair: 'short', hairColor: '#3b2a1d', hat: null, pack: '#6b5a44', accent: '#cfd6dd' },
  { id: 'trailblazer', name: 'Trailblazer', blurb: 'Hiking jacket and a beanie for cold summits.',
    shirt: '#3c6e47', sleeve: '#3c6e47', cuff: '#3c6e47', pants: '#b89b6a', shoes: '#5a3d2b', hair: 'short', hairColor: '#2a1d14', hat: 'beanie', hatColor: '#d9822b', pack: '#7a4b2a', accent: '#d9822b' },
  { id: 'shoreline', name: 'Shoreline', blurb: 'Lifeguard red, always on watch.',
    shirt: '#d63a3a', sleeve: 'skin', cuff: 'skin', pants: '#f2c94c', shoes: '#e9e9e9', hair: 'long', hairColor: '#c99a4e', hat: null, pack: '#d63a3a', accent: '#f2c94c' },
  { id: 'nightshift', name: 'Night Shift', blurb: 'Dark work jacket with reflective trim.',
    shirt: '#24272c', sleeve: '#24272c', cuff: '#c7ff3d', pants: '#3a3d42', shoes: '#151515', hair: 'buzz', hairColor: '#111111', hat: null, pack: '#3a3d42', accent: '#c7ff3d' },
  { id: 'medic', name: 'Field Medic', blurb: 'Scrubs, sneakers and a steady hand.',
    shirt: '#2aa198', sleeve: 'skin', cuff: 'skin', pants: '#2aa198', shoes: '#f4f4f4', hair: 'bun', hairColor: '#5b3a24', hat: null, pack: '#f4f4f4', accent: '#e94f4f' },
  { id: 'mechanic', name: 'Grease Monkey', blurb: 'Coveralls and a cap, ready to fix anything.',
    shirt: '#2f5d8a', sleeve: '#2f5d8a', cuff: '#2f5d8a', pants: '#2f5d8a', shoes: '#4a3526', hair: 'short', hairColor: '#7a5230', hat: 'cap', hatColor: '#c0392b', pack: '#555b61', accent: '#c0392b' },
  { id: 'skater', name: 'Kickflip', blurb: 'Orange tee, ripped jeans, fresh sneakers.',
    shirt: '#f08a24', sleeve: 'skin', cuff: 'skin', pants: '#5a7bb5', shoes: '#ffffff', hair: 'long', hairColor: '#1d1d1d', hat: 'cap', hatColor: '#1d1d1d', pack: '#1d1d1d', accent: '#f08a24' },
  { id: 'commuter', name: 'Commuter', blurb: 'Navy suit. Late for a meeting.',
    shirt: '#1f2f4f', sleeve: '#1f2f4f', cuff: '#1f2f4f', pants: '#1f2f4f', shoes: '#2a1a10', hair: 'short', hairColor: '#4a4a4a', hat: null, pack: '#3b2b20', accent: '#e8e8e8' },
  { id: 'highland', name: 'Highland', blurb: 'Red flannel and dark denim.',
    shirt: '#a8323a', sleeve: '#a8323a', cuff: '#a8323a', pants: '#2b3445', shoes: '#4b2e1e', hair: 'long', hairColor: '#8a4b23', hat: null, pack: '#4b2e1e', accent: '#2b2b2b' },
  { id: 'sundown', name: 'Sundown', blurb: 'Purple hoodie for evening drops.',
    shirt: '#6a3fb5', sleeve: '#6a3fb5', cuff: '#6a3fb5', pants: '#202020', shoes: '#d8d8d8', hair: 'bun', hairColor: '#e0b0ff', hat: null, pack: '#202020', accent: '#ffcc33' },
  { id: 'ranger', name: 'Ranger', blurb: 'Olive field gear for the long rotation.',
    shirt: '#5b6b3a', sleeve: '#5b6b3a', cuff: '#5b6b3a', pants: '#4a4f38', shoes: '#3a2a1a', hair: 'buzz', hairColor: '#2a2a2a', hat: 'cap', hatColor: '#5b6b3a', pack: '#4a4f38', accent: '#b0b38a' },
  { id: 'arctic', name: 'Whiteout', blurb: 'Snow parka, built for the summit.',
    shirt: '#eef3f7', sleeve: '#eef3f7', cuff: '#eef3f7', pants: '#9fb3c8', shoes: '#4b5563', hair: 'short', hairColor: '#d9c08f', hat: 'beanie', hatColor: '#4aa3df', pack: '#4aa3df', accent: '#4aa3df' },
];

export const outfitById = (id) => OUTFITS.find((o) => o.id === id) || OUTFITS[0];
