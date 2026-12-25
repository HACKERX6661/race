// One-shot patch: tidy the real-brand table in src/core/rosterData.js (split multi-marque blocks).
const fs = require('fs');
const p = 'src/core/rosterData.js';
let s = fs.readFileSync(p, 'utf8');
const swap = (a, b) => {
  if (!s.includes(a)) { console.log('MISS:', a.slice(0, 60)); return; }
  s = s.split(a).join(b);
};

swap(`  ['Chevrolet Truck / Jeep', [
    ['Wrangler Rubicon', R, 1986, 2024, 52000, 'SUV'],
    ['Gladiator Mojave', R, 2020, 2024, 58000, 'SUV'],
    ['Grand Cherokee Trackhawk', R, 2017, 2021, 96000, 'SUV'],
    ['CJ-7 Renegade', R, 1976, 1986, 34000, 'SUV'],
  ]],`, `  ['Jeep', [
    ['CJ-7 Renegade', R, 1976, 1986, 34000, 'SUV'],
    ['Wrangler Rubicon', R, 1986, 2024, 52000, 'SUV'],
    ['Grand Cherokee Trackhawk', R, 2017, 2021, 96000, 'SUV'],
    ['Gladiator Mojave', R, 2020, 2024, 58000, 'SUV'],
  ]],`);

swap(`  ['Honda / Acura NSX & Tuner Icons', [
    ['Civic EG6 SiR', T, 1991, 1995, 18000, 'Touge'],
    ['Integra DC5 Type S', T, 2001, 2006, 26000, 'Touge'],
    ['Prelude Si', T, 1987, 2001, 22000, 'Touge'],
  ]],`, `  ['Acura', [
    ['Integra GS-R', T, 1994, 2001, 24000, 'Touge'],
    ['NSX Type S', C, 1997, 2005, 150000, 'Supercar'],
    ['RSX Type S', T, 2002, 2006, 22000, 'Touge'],
    ['TSX A-Spec', T, 2004, 2014, 26000, 'Street'],
  ]],`);

swap(`  ['Datsun / Prince', [`, `  ['Datsun', [`);

swap(`  ['Auto Union / Maybach / Talbot', [
    ['Auto Union Type C', G, 1936, 1937, 2200000, 'Classic'],
    ['Maybach Zeppelin DS8', C, 1930, 1939, 660000, 'Classic'],
    ['Talbot-Lago T150-C', C, 1937, 1939, 1400000, 'Classic'],
  ]],`, `  ['Maybach', [
    ['Zeppelin DS8', C, 1930, 1939, 660000, 'Classic'],
    ['Type C Silver Arrow', G, 1936, 1937, 2200000, 'Classic'],
    ['SW38 Stromlinie', C, 1937, 1939, 1400000, 'Classic'],
  ]],`);

swap(`  ['Renault / Alpine', [
    ['Alpine A110 1600S', R, 1969, 1974, 98000, 'Classic'],
    ['R5 Turbo 2', R, 1982, 1986, 110000, 'Rally'],
    ['Clio V6 Renault Sport', T, 2001, 2005, 68000, 'Touge'],
    ['Megane R.S. Trophy-R', T, 2019, 2021, 64000, 'Touge'],
    ['Alpine A110 S', C, 2018, 2024, 72000, 'Street'],
  ]],`, `  ['Alpine', [
    ['A110 1600S', R, 1969, 1974, 98000, 'Classic'],
    ['A310 V6', R, 1976, 1984, 42000, 'Classic'],
    ['A110 S', C, 2018, 2024, 72000, 'Street'],
    ['A110 R', G, 2022, 2024, 130000, 'Track'],
  ]],
  ['Renault', [
    ['R5 Turbo 2', R, 1982, 1986, 110000, 'Rally'],
    ['Clio V6 Renault Sport', T, 2001, 2005, 68000, 'Touge'],
    ['Megane R.S. Trophy-R', T, 2019, 2021, 64000, 'Touge'],
    ['Twingo R.S.', T, 2008, 2013, 16000, 'Touge'],
  ]],`);

swap(`  ['Peugeot / Citroën', [
    ['205 GTI', T, 1984, 1992, 26000, 'Touge'],
    ['205 T16', R, 1984, 1986, 180000, 'Rally'],
    ['306 GTI-6', T, 1996, 2001, 18000, 'Touge'],
    ['DS 21', C, 1955, 1975, 38000, 'Classic'],
  ]],`, `  ['Peugeot', [
    ['205 GTI', T, 1984, 1992, 26000, 'Touge'],
    ['205 T16', R, 1984, 1986, 180000, 'Rally'],
    ['306 GTI-6', T, 1996, 2001, 18000, 'Touge'],
    ['504 Coupé', C, 1968, 1979, 28000, 'Classic'],
  ]],
  ['Citroën', [
    ['DS 21', C, 1955, 1975, 38000, 'Classic'],
    ['2CV6', C, 1948, 1990, 11000, 'Classic'],
    ['SM', C, 1970, 1975, 62000, 'Classic'],
  ]],`);

swap(`  ['Fiat / Abarth', [
    ['500 F', C, 1957, 1975, 12000, 'Classic'],
    ['Abarth 595 SS', C, 1964, 1971, 38000, 'Classic'],
    ['124 Spider Abarth', T, 2016, 2022, 28000, 'Touge'],
    ['695 Biposto', T, 2014, 2020, 44000, 'Touge'],
  ]],`, `  ['Fiat', [
    ['500 F', C, 1957, 1975, 12000, 'Classic'],
    ['Dino 246 GT', C, 1969, 1974, 320000, 'Classic'],
    ['124 Spider Abarth', T, 2016, 2022, 28000, 'Touge'],
  ]],
  ['Abarth', [
    ['595 SS', C, 1964, 1971, 38000, 'Classic'],
    ['131 Rally', R, 1976, 1981, 84000, 'Rally'],
    ['695 Biposto', T, 2014, 2020, 44000, 'Touge'],
  ]],`);

swap(`  ['Kia / Hyundai', [
    ['Stinger GT', M, 2018, 2023, 42000, 'Street'],
    ['i30 N', T, 2018, 2024, 32000, 'Touge'],
    ['Veloster N', T, 2019, 2022, 30000, 'Touge'],
    ['EV6 GT', T, 2022, 2025, 56000, 'Street'],
  ]],`, `  ['Hyundai', [
    ['i30 N', T, 2018, 2024, 32000, 'Touge'],
    ['Veloster N', T, 2019, 2022, 30000, 'Touge'],
    ['N Vision 74', H, 2024, 2025, 240000, 'Supercar'],
  ]],
  ['Kia', [
    ['Stinger GT', M, 2018, 2023, 42000, 'Street'],
    ['EV6 GT', T, 2022, 2025, 56000, 'Street'],
  ]],`);

swap(`  ['GMC / Ram / Hennessey', [
    ['GMC Syclone', R, 1991, 1991, 68000, 'SUV'],
    ['Ram TRX', R, 2021, 2024, 92000, 'SUV'],
    ['Hennessey Venom F5', H, 2021, 2025, 3100000, 'Supercar'],
    ['Shelby Cobra 427', C, 1965, 1967, 1400000, 'Classic'],
    ['Shelby GT500', M, 2007, 2022, 96000, 'Muscle'],
  ]],`, `  ['Shelby', [
    ['Cobra 427', C, 1965, 1967, 1400000, 'Classic'],
    ['GT500', M, 2007, 2022, 96000, 'Muscle'],
    ['GT350R', G, 2015, 2020, 84000, 'Track'],
    ['Series 1', C, 1999, 1999, 140000, 'Supercar'],
  ]],
  ['Hennessey', [
    ['Venom GT', H, 2011, 2017, 1400000, 'Supercar'],
    ['Venom F5', H, 2021, 2025, 3100000, 'Supercar'],
  ]],
  ['Ram', [
    ['TRX', R, 2021, 2024, 92000, 'SUV'],
    ['2500 Power Wagon', R, 2014, 2024, 64000, 'SUV'],
  ]],
  ['GMC', [
    ['Syclone', R, 1991, 1991, 68000, 'SUV'],
    ['Typhoon', R, 1992, 1993, 62000, 'SUV'],
  ]],`);

swap(`  ['TVR / Morgan / Caterham', [
    ['TVR Sagaris', C, 2005, 2006, 120000, 'Supercar'],
    ['TVR Speed 12', H, 1998, 2000, 380000, 'Supercar'],
    ['Morgan Aero 8', C, 2001, 2018, 140000, 'Supercar'],
    ['Caterham Seven 620R', T, 2013, 2024, 78000, 'Track'],
  ]],`, `  ['TVR', [
    ['Griffith 500', C, 1992, 2000, 58000, 'Supercar'],
    ['Speed 12', H, 1998, 2000, 380000, 'Supercar'],
    ['Sagaris', C, 2005, 2006, 120000, 'Supercar'],
  ]],
  ['Morgan', [
    ['Aero 8', C, 2001, 2018, 140000, 'Supercar'],
    ['Plus 8', C, 2012, 2019, 120000, 'Supercar'],
  ]],
  ['Caterham', [
    ['Seven 620R', T, 2013, 2024, 78000, 'Track'],
    ['Seven 170', T, 2021, 2024, 38000, 'Touge'],
  ]],`);

fs.writeFileSync(p, s);
console.log('rosterData patched, length', s.length);
