import type { DuneGeometry, DuneMorphology, DuneSite, RegionId } from '../types/dune.ts';

export interface RegionMetadata {
  id: RegionId;
  nameAr: string;
  nameEn: string;
  utmZone: string;
  summaryAr: string;
  polygon: [number, number][]; // [lon, lat]
  color: string;
}

export interface MorphologyMetadata {
  id: DuneMorphology;
  nameAr: string;
  nameEn: string;
  characteristicsAr: string;
  keyElementsEn: string;
  color: string;
}

function offsetMetersLonLat(
  originLat: number,
  originLon: number,
  forwardM: number,
  rightM: number,
  azimuthDeg: number
): [number, number] {
  const azRad = (azimuthDeg * Math.PI) / 180;
  const sinAz = Math.sin(azRad);
  const cosAz = Math.cos(azRad);
  // Forward axis along azimuthDeg, right axis at azimuthDeg + 90
  const eastM = forwardM * sinAz + rightM * cosAz;
  const northM = forwardM * cosAz - rightM * sinAz;

  const mPerDegLat = 111132.95;
  const mPerDegLon = 111319.49 * Math.max(0.2, Math.cos((originLat * Math.PI) / 180));

  return [
    Number((originLon + eastM / mPerDegLon).toFixed(6)),
    Number((originLat + northM / mPerDegLat).toFixed(6)),
  ];
}

function approxAreaM2FromRing(ring: [number, number][]): number {
  if (ring.length < 3) return 0;
  const meanLatRad =
    (ring.reduce((s, p) => s + p[1], 0) / ring.length) * (Math.PI / 180);
  const mPerDegLat = 111132.95;
  const mPerDegLon = 111319.49 * Math.cos(meanLatRad);
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [lon1, lat1] = ring[i];
    const [lon2, lat2] = ring[(i + 1) % ring.length];
    sum += lon1 * mPerDegLon * (lat2 * mPerDegLat) - lon2 * mPerDegLon * (lat1 * mPerDegLat);
  }
  return Math.round((Math.abs(sum) / 2) * 10) / 10;
}

function approxLineLengthM(coords: [number, number][]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const [lon1, lat1] = coords[i];
    const [lon2, lat2] = coords[i + 1];
    const meanLatRad = (((lat1 + lat2) / 2) * Math.PI) / 180;
    const dx = (lon2 - lon1) * 111319.49 * Math.cos(meanLatRad);
    const dy = (lat2 - lat1) * 111132.95;
    total += Math.hypot(dx, dy);
  }
  return Math.round(total * 10) / 10;
}

function buildBarchanGeometry(
  lat: number,
  lon: number,
  hornSpanM: number,
  bodyLengthM: number,
  azimuthDeg: number,
  labelAr = 'مضلع هلالي توضيحي معاير بالأدبيات (Curated Seed Geometry)'
): { geometry: DuneGeometry; areaM2: number; crestLengthM: number } {
  const halfSpan = hornSpanM / 2;
  const pts: [number, number][] = [
    // Windward nose -> right flank -> sharp right horn -> concave slip face -> left horn -> left flank
    offsetMetersLonLat(lat, lon, -bodyLengthM * 0.45, 0, azimuthDeg),
    offsetMetersLonLat(lat, lon, -bodyLengthM * 0.34, halfSpan * 0.48, azimuthDeg),
    offsetMetersLonLat(lat, lon, -bodyLengthM * 0.1, halfSpan * 0.86, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.25, halfSpan * 1.0, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.64, halfSpan * 0.88, azimuthDeg), // Right horn tip
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.36, halfSpan * 0.56, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.15, halfSpan * 0.24, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.08, 0, azimuthDeg), // Slip-face concavity
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.16, -halfSpan * 0.25, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.38, -halfSpan * 0.58, azimuthDeg),
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.62, -halfSpan * 0.9, azimuthDeg), // Left horn tip
    offsetMetersLonLat(lat, lon, bodyLengthM * 0.22, -halfSpan * 0.98, azimuthDeg),
    offsetMetersLonLat(lat, lon, -bodyLengthM * 0.12, -halfSpan * 0.82, azimuthDeg),
    offsetMetersLonLat(lat, lon, -bodyLengthM * 0.35, -halfSpan * 0.46, azimuthDeg),
  ];
  pts.push(pts[0]);

  return {
    geometry: {
      type: 'Polygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: labelAr,
      coordinates: [pts],
    },
    areaM2: approxAreaM2FromRing(pts),
    crestLengthM: approxLineLengthM(pts),
  };
}

function buildTransverseGeometry(
  lat: number,
  lon: number,
  ridgeWidthM: number,
  depthM: number,
  azimuthDeg: number,
  labelAr = 'مضلع سلسلة مستعرضة متموجة (Curated Seed Geometry)'
): { geometry: DuneGeometry; areaM2: number; crestLengthM: number } {
  const halfW = ridgeWidthM / 2;
  const halfD = depthM / 2;
  const pts: [number, number][] = [
    offsetMetersLonLat(lat, lon, -halfD * 0.9, -halfW, azimuthDeg),
    offsetMetersLonLat(lat, lon, -halfD * 1.1, -halfW * 0.6, azimuthDeg),
    offsetMetersLonLat(lat, lon, -halfD * 0.8, -halfW * 0.2, azimuthDeg),
    offsetMetersLonLat(lat, lon, -halfD * 1.15, halfW * 0.25, azimuthDeg),
    offsetMetersLonLat(lat, lon, -halfD * 0.85, halfW * 0.68, azimuthDeg),
    offsetMetersLonLat(lat, lon, -halfD * 0.65, halfW, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.75, halfW * 0.94, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.55, halfW * 0.58, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.95, halfW * 0.18, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.58, -halfW * 0.25, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.9, -halfW * 0.65, azimuthDeg),
    offsetMetersLonLat(lat, lon, halfD * 0.65, -halfW * 0.96, azimuthDeg),
  ];
  pts.push(pts[0]);

  return {
    geometry: {
      type: 'Polygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: labelAr,
      coordinates: [pts],
    },
    areaM2: approxAreaM2FromRing(pts),
    crestLengthM: approxLineLengthM(pts),
  };
}

function buildStarGeometry(
  lat: number,
  lon: number,
  armRadiusM: number,
  azimuthDeg: number,
  labelAr = 'مضلع كثيب نجمي متعدد الأذرع (Curated Seed Geometry)'
): { geometry: DuneGeometry; areaM2: number; crestLengthM: number } {
  const arms = [
    { fwd: 1.0, right: 0.08 },
    { fwd: 0.26, right: 0.24 },
    { fwd: 0.12, right: 0.96 },
    { fwd: -0.22, right: 0.28 },
    { fwd: -0.92, right: 0.18 },
    { fwd: -0.34, right: -0.15 },
    { fwd: -0.68, right: -0.82 },
    { fwd: -0.1, right: -0.3 },
    { fwd: 0.22, right: -0.95 },
    { fwd: 0.28, right: -0.22 },
  ];
  const pts = arms.map((a) =>
    offsetMetersLonLat(lat, lon, a.fwd * armRadiusM, a.right * armRadiusM, azimuthDeg)
  );
  pts.push(pts[0]);

  return {
    geometry: {
      type: 'Polygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: labelAr,
      coordinates: [pts],
    },
    areaM2: approxAreaM2FromRing(pts),
    crestLengthM: approxLineLengthM(pts),
  };
}

function buildSandSheetGeometry(
  lat: number,
  lon: number,
  widthM: number,
  lengthM: number,
  azimuthDeg: number,
  labelAr = 'مضلع فرشة رملية وتموجات سطحية (Curated Seed Geometry)'
): { geometry: DuneGeometry; areaM2: number; crestLengthM: number } {
  const hw = widthM / 2;
  const hl = lengthM / 2;
  const pts: [number, number][] = [
    offsetMetersLonLat(lat, lon, -hl * 0.95, -hw * 0.25, azimuthDeg),
    offsetMetersLonLat(lat, lon, -hl * 0.72, hw * 0.55, azimuthDeg),
    offsetMetersLonLat(lat, lon, -hl * 0.18, hw * 0.96, azimuthDeg),
    offsetMetersLonLat(lat, lon, hl * 0.45, hw * 0.85, azimuthDeg),
    offsetMetersLonLat(lat, lon, hl * 0.98, hw * 0.3, azimuthDeg),
    offsetMetersLonLat(lat, lon, hl * 0.82, -hw * 0.42, azimuthDeg),
    offsetMetersLonLat(lat, lon, hl * 0.25, -hw * 0.94, azimuthDeg),
    offsetMetersLonLat(lat, lon, -hl * 0.48, -hw * 0.88, azimuthDeg),
  ];
  pts.push(pts[0]);

  return {
    geometry: {
      type: 'Polygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: labelAr,
      coordinates: [pts],
    },
    areaM2: approxAreaM2FromRing(pts),
    crestLengthM: approxLineLengthM(pts),
  };
}

function buildSinuousCrestLine(
  lat: number,
  lon: number,
  lengthM: number,
  azimuthDeg: number,
  amplitudeM: number,
  labelAr = 'خط قمة سيفي متعرج توضيحي (Curated Seed Geometry)'
): { geometry: DuneGeometry; crestLengthM: number } {
  const steps = 9;
  const coords: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const frac = i / (steps - 1) - 0.5;
    const fwd = frac * lengthM;
    const wave = Math.sin(frac * Math.PI * 3) * amplitudeM;
    coords.push(offsetMetersLonLat(lat, lon, fwd, wave, azimuthDeg));
  }
  return {
    geometry: {
      type: 'LineString',
      geometryTier: 'curated_seed',
      geometryLabelAr: labelAr,
      coordinates: coords,
    },
    crestLengthM: approxLineLengthM(coords),
  };
}

export const REGIONS: RegionMetadata[] = [
  {
    id: 'great_sand_sea',
    nameAr: 'بحر الرمال الأعظم',
    nameEn: 'Great Sand Sea',
    utmZone: 'UTM 35N (EPSG:32635)',
    summaryAr:
      'أكبر حوض رملي في الصحراء الغربية بمحاذاة الحدود الليبية، تهيمن عليه الكثبان الطولية السيفية العملاقة مع تداخلات هلالية ونجمية في النطاقات الجنوبية.',
    polygon: [
      [25.0, 29.0],
      [26.8, 28.9],
      [27.4, 26.8],
      [26.7, 24.4],
      [25.0, 24.2],
    ],
    color: '#F59E0B',
  },
  {
    id: 'farafra',
    nameAr: 'بحر رمال الفرافرة',
    nameEn: 'Farafra Sand Sea',
    utmZone: 'UTM 35N (EPSG:32635)',
    summaryAr:
      'نطاق انتقالي بين منخفض الفرافرة والبحرية؛ يشهد نشاطاً ملحوظاً للكثبان الهلالية والمستعرضة على الحافة الشرقية المهددة لطرق الاستصلاح.',
    polygon: [
      [27.4, 27.9],
      [28.6, 27.8],
      [28.7, 26.5],
      [27.5, 26.6],
    ],
    color: '#FB923C',
  },
  {
    id: 'kharga_dakhla',
    nameAr: 'ممرات الواحات الخارجة والداخلة',
    nameEn: 'Kharga & Dakhla Oases Corridors',
    utmZone: 'UTM 36N (EPSG:32636)',
    summaryAr:
      'أكثر الممرات حركية في مصر بامتداد حزام أبو محرك، حيث تزحف الكثبان الهلالية بمعدلات مرتفعة نحو الجنوب والجنوب الشرقي وتهدد الطرق والآبار.',
    polygon: [
      [28.8, 26.2],
      [31.1, 26.3],
      [31.2, 24.4],
      [29.0, 24.6],
    ],
    color: '#EF4444',
  },
  {
    id: 'siwa',
    nameAr: 'أطراف سيوة',
    nameEn: 'Siwa Perimeter',
    utmZone: 'UTM 35N (EPSG:32635)',
    summaryAr:
      'نطاق مختلط يحد منخفض سيوة جنوباً وغرباً، تبرز فيه الكثبان النجمية متعددة الأذرع والفرشات الرملية والتموجات تحت تأثير نظم رياح فصلية متقلبة.',
    polygon: [
      [24.9, 29.5],
      [26.4, 29.5],
      [26.3, 28.8],
      [24.9, 28.8],
    ],
    color: '#38BDF8',
  },
  {
    id: 'north_sinai',
    nameAr: 'أحزمة كثبان شمال سيناء',
    nameEn: 'North Sinai Dune Belts',
    utmZone: 'UTM 36N (EPSG:32636)',
    summaryAr:
      'أحزمة ساحلية وداخلية تمتد من القنطرة شرق وبئر العبد حتى العريش ورفح؛ تشمل كثباناً مستعرضة وهلالية وفرشات رملية تتفاعل مع الطريق الدولي الساحلي.',
    polygon: [
      [32.35, 31.25],
      [34.25, 31.3],
      [34.25, 30.65],
      [32.35, 30.65],
    ],
    color: '#2DD4BF',
  },
  {
    id: 'east_oweinat',
    nameAr: 'شرق العوينات وتوشكى',
    nameEn: 'East Oweinat & Toshka Corridors',
    utmZone: 'UTM 35N–36N (EPSG:32635/32636)',
    summaryAr:
      'ممرات الرمال النشطة في أقصى جنوب الصحراء الغربية عند امتداد درب الأربعين ومشاريع استصلاح شرق العوينات ومفيض توشكى.',
    polygon: [
      [27.4, 23.4],
      [31.3, 23.4],
      [31.3, 22.1],
      [27.4, 22.1],
    ],
    color: '#A78BFA',
  },
  {
    id: 'west_nile_natrun',
    nameAr: 'غرب النيل ووادي النطرون',
    nameEn: 'West Nile Fringe & Wadi El-Natrun',
    utmZone: 'UTM 36N (EPSG:32636)',
    summaryAr:
      'الحزام الرملي المحاذي لحافة وادي النيل والظهير الصحراوي لغرب الدلتا ومنخفض وادي النطرون وممرات الغرد شمال المنيا.',
    polygon: [
      [29.5, 30.7],
      [31.0, 30.7],
      [31.0, 27.9],
      [29.6, 27.9],
    ],
    color: '#34D399',
  },
];

export const MORPHOLOGY_TYPES: MorphologyMetadata[] = [
  {
    id: 'barchan',
    nameAr: 'الكثبان الهلالية',
    nameEn: 'Barchan Dunes',
    characteristicsAr:
      'كثبان منفردة أو متلاحقة ذات قرون متجهة مع الريح، ومنحدر مواجه للرياح لطيف (10°–14°) ووجه انزلاق حاد (32°–34°). الأعلى سرعة في الزحف السنوي.',
    keyElementsEn: 'Horns · Slip-face · Windward slope',
    color: '#F59E0B',
  },
  {
    id: 'linear',
    nameAr: 'الكثبان الطولية / السيفية',
    nameEn: 'Linear / Seif Dunes',
    characteristicsAr:
      'قمم ممتدة حادة ومتعرجة لعشرات الكيلومترات تتشكل تحت أنظمة رياح ثنائية الاتجاه أو فصلية، ويهيمن عليها الاستطالة الطولية أكثر من الزحف الجانبي.',
    keyElementsEn: 'Crest lines · Bidirectional / seasonal wind regimes',
    color: '#FBBF24',
  },
  {
    id: 'star',
    nameAr: 'الكثبان النجمية',
    nameEn: 'Star Dunes',
    characteristicsAr:
      'تشكيلات هرمية ذات قمم عالية وأذرع متعددة (3–5 أذرع) تتكون في مناطق تلاقي الرياح متعددة الاتجاهات؛ زحفها الصافي بطيء مع نمو رأسي وتذبذب الأذرع.',
    keyElementsEn: 'Multi-armed peaks · Multidirectional winds',
    color: '#38BDF8',
  },
  {
    id: 'transverse',
    nameAr: 'الكثبان المستعرضة',
    nameEn: 'Transverse Dunes',
    characteristicsAr:
      'سلاسل متموجة متعامدة مع اتجاه الريح السائد في البيئات غزيرة الإمداد الرملي؛ تنتج عن التحام الكثبان الهلالية وتتميز بأوجه انزلاق طويلة متصلة.',
    keyElementsEn: 'Coalesced crests · Perpendicular slip-faces',
    color: '#FB923C',
  },
  {
    id: 'sand_sheet',
    nameAr: 'الفرشات الرملية والتموجات',
    nameEn: 'Sand Sheets & Ripples',
    characteristicsAr:
      'غطاءات رملية منبسطة أو متموجة منخفضة التضرس دون وجوه انزلاق حادة، تعكس عمليات تذرية وتراكم سطحي مستمر وانتشار الرمال نحو الأراضي الزراعية.',
    keyElementsEn: 'Low-relief sheet · Surface ripples · Deflation/Accretion',
    color: '#94A3B8',
  },
];

// Precompute calibrated morphometric geometries anchored on the 2024 centroid/crest
const ginahGeom = {
  geometry: {
    type: 'Polygon' as const,
    geometryTier: 'curated_seed' as const,
    geometryLabelAr: 'مضلع هلالي توضيحي تقريبي (Curated Seed Geometry)',
    coordinates: [
      [
        [30.5076, 25.2728],
        [30.5082, 25.2727],
        [30.5088, 25.2721],
        [30.5091, 25.2712],
        [30.5086, 25.2716],
        [30.5081, 25.2718],
        [30.5076, 25.2715],
        [30.5072, 25.271],
        [30.5073, 25.2721],
        [30.5076, 25.2728],
      ] as [number, number][],
    ],
  },
};
const abuMuharikNorthGeom = buildBarchanGeometry(25.7382, 30.4495, 234, 195, 161);
const dakhlaQasrGeom = buildTransverseGeometry(25.7156, 28.9137, 360, 145, 160);
const gssSouthBarchanGeom = buildBarchanGeometry(25.409, 25.8138, 209, 175, 195);
const farafraQarawinGeom = buildBarchanGeometry(27.1445, 28.2164, 165, 145, 148);
const farafraLinearGeom = buildSinuousCrestLine(26.8608, 28.4108, 4200, 159, 68);
const arishSheetGeom = buildSandSheetGeometry(31.0268, 33.894, 540, 320, 121);

// New documented sites across Egypt's 7 sand provinces (24 total curated sites)
const khargaBarisGeom = buildBarchanGeometry(24.6928, 30.5882, 168, 142, 164);
const khargaMahariqGeom = buildBarchanGeometry(25.5612, 30.5918, 212, 178, 162);
const dakhlaMutGeom = buildBarchanGeometry(25.4795, 28.9182, 184, 152, 163);
const dakhlaBalatGeom = buildTransverseGeometry(25.5734, 29.2712, 410, 165, 158);
const gssCentralSeifGeom = buildSinuousCrestLine(26.284, 25.782, 7600, 165, 95);
const gssAbuMinqarGeom = buildBarchanGeometry(26.4824, 27.6485, 194, 162, 160);
const farafraWhiteGeom = buildBarchanGeometry(27.2742, 28.0825, 158, 134, 154);
const farafraSouthSheetGeom = buildSandSheetGeometry(26.642, 27.845, 620, 380, 158);
const siwaZeitunGeom = buildSinuousCrestLine(29.138, 25.792, 4800, 152, 62);
const siwaMaragiGeom = buildBarchanGeometry(29.218, 25.312, 176, 148, 145);
const oweinatBeltGeom = buildBarchanGeometry(22.584, 28.462, 224, 186, 169);
const toshkaSpillwayGeom = buildBarchanGeometry(22.912, 30.914, 162, 138, 166);
const natrunGhardGeom = buildSandSheetGeometry(30.362, 30.168, 520, 290, 136);
const westMinyaBarchanGeom = buildBarchanGeometry(28.148, 30.482, 156, 132, 161);
const qantaraEastGeom = buildBarchanGeometry(30.892, 32.518, 188, 155, 118);

export const EGYPT_DUNE_SITES: DuneSite[] = [
  {
    id: 'kharga-ginah-barchan',
    nameAr: 'مجمع كثبان جناح الهلالي — جنوب الخارجة',
    nameEn: 'Ginah Barchan Complex — South Kharga',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية سائدة (NNW)',
    windRegimeEn: 'Unimodal NNW Trade Winds',
    windwardSlopeDeg: 11.5,
    slipFaceDeg: 33.4,
    elevationBaseM: 58,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      {
        year: 1984,
        lat: 25.2768,
        lon: 30.5061,
        crestHeightM: 11.2,
        hornWidthM: 145,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'كثيب هلالي منفرد متماثل القرون شمال خط الآبار الزراعية بقرية جناح.',
        resolutionM: 30,
        sensorSource: 'Landsat 5 TM (30m)',
        uncertaintyM: 15,
        sourceTier: 'curated_seed',
      },
      {
        year: 1995,
        lat: 25.2756,
        lon: 30.5065,
        crestHeightM: 12.1,
        hornWidthM: 152,
        morphologyProcess: 'horn_shift',
        morphologyNoteAr: 'استطالة طفيفة في القرن الشرقي وانحراف طفيف نحو الجنوب الجنوب الشرقي.',
        resolutionM: 30,
        sensorSource: 'Landsat 5 TM (30m)',
        uncertaintyM: 12,
        sourceTier: 'curated_seed',
      },
      {
        year: 2005,
        lat: 25.2744,
        lon: 30.507,
        crestHeightM: 12.8,
        hornWidthM: 164,
        morphologyProcess: 'accretion',
        morphologyNoteAr: 'زيادة في ارتفاع القمة بمقدار 0.7 م نتيجة التحام كثيب هلالي أصغر من الشمال.',
        resolutionM: 15,
        sensorSource: 'Landsat 7 ETM+ Pan-Sharpened (15m)',
        uncertaintyM: 8,
        sourceTier: 'curated_seed',
      },
      {
        year: 2015,
        lat: 25.2731,
        lon: 30.5075,
        crestHeightM: 13.4,
        hornWidthM: 171,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'زحف منتظم بمعدل ~14 م/سنة مع اقتراب حافة الانزلاق من حرم طريق الخارجة–باريس.',
        resolutionM: 10,
        sensorSource: 'Sentinel-2 MSI (10m)',
        uncertaintyM: 5,
        sourceTier: 'curated_seed',
      },
      {
        year: 2024,
        lat: 25.2719,
        lon: 30.508,
        crestHeightM: 13.9,
        hornWidthM: 178,
        morphologyProcess: 'horn_shift',
        morphologyNoteAr: 'تقدم مستمر لقاعدة وجه الانزلاق لمسافة ~210 م شمال طريق الخارجة–باريس.',
        resolutionM: 3,
        sensorSource: 'PlanetScope / Sentinel-2 Baseline (3–10m)',
        uncertaintyM: 3.5,
        sourceTier: 'curated_seed',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق الخارجة – باريس الصحراوي ومزارع جناح',
      nameEn: 'Kharga–Baris Highway & Ginah Farms',
      type: 'highway',
      lat: 25.2701,
      lon: 30.5087,
    },
    scientificNotesAr:
      'يمثل ممر جناح بالخارجة أحد أسرع نطاقات الكثبان الهلالية الموثقة في الصحراء الغربية؛ تتسارع الكتلة الرملية في الممرات المنخفضة الخالية من الغطاء النباتي.',
    geometry: ginahGeom.geometry,
    areaM2: approxAreaM2FromRing(ginahGeom.geometry.coordinates[0]),
    crestLengthM: approxLineLengthM(ginahGeom.geometry.coordinates[0]),
  },
  {
    id: 'kharga-abu-muharik-north',
    nameAr: 'حزام أبو محرك — ممر شمال الخارجة',
    nameEn: 'Abu Muharik Belt — North Kharga Corridor',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية شمالية غربية ثابتة الاتجاه (NNW)',
    windRegimeEn: 'Persistent NNW Wind Corridor',
    windwardSlopeDeg: 12.2,
    slipFaceDeg: 33.8,
    elevationBaseM: 126,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      {
        year: 1984,
        lat: 25.742,
        lon: 30.448,
        crestHeightM: 16.5,
        hornWidthM: 210,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'سلسلة هلالية نشطة على المحور الرئيسي لحزام أبو محرك.',
        resolutionM: 30,
        sensorSource: 'Landsat 5 TM (30m)',
        uncertaintyM: 15,
        sourceTier: 'curated_seed',
      },
      {
        year: 1995,
        lat: 25.741,
        lon: 30.4484,
        crestHeightM: 17.0,
        hornWidthM: 215,
        morphologyProcess: 'coalescence',
        morphologyNoteAr: 'اندماج كثيبين متتاليين مكونين مركباً هلالياً مضاعفاً.',
        resolutionM: 30,
        sensorSource: 'Landsat 5 TM (30m)',
        uncertaintyM: 12,
        sourceTier: 'curated_seed',
      },
      {
        year: 2005,
        lat: 25.74,
        lon: 30.4488,
        crestHeightM: 17.4,
        hornWidthM: 222,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'تراجع في السرعة النسبية بسبب تضخم الكتلة وزيادة الارتفاع.',
        resolutionM: 15,
        sensorSource: 'Landsat 7 ETM+ (15m)',
        uncertaintyM: 8,
        sourceTier: 'curated_seed',
      },
      {
        year: 2015,
        lat: 25.7391,
        lon: 30.4491,
        crestHeightM: 17.8,
        hornWidthM: 228,
        morphologyProcess: 'migration',
        morphologyNoteAr: 'استقرار نسبي في اتجاه المحور نحو 161° مع ثبات شكل القرون.',
        resolutionM: 10,
        sensorSource: 'Sentinel-2 MSI (10m)',
        uncertaintyM: 5,
        sourceTier: 'curated_seed',
      },
      {
        year: 2024,
        lat: 25.7382,
        lon: 30.4495,
        crestHeightM: 18.1,
        hornWidthM: 234,
        morphologyProcess: 'accretion',
        morphologyNoteAr: 'تراكم رملي عند القمة مع تقدم نحو خط سكة حديد فوسفات أبو طرطور.',
        resolutionM: 10,
        sensorSource: 'Sentinel-2 MSI (10m)',
        uncertaintyM: 4,
        sourceTier: 'curated_seed',
      },
    ],
    nearestInfra: {
      nameAr: 'طريق الخارجة – أسيوط وخط سكة حديد أبو طرطور',
      nameEn: 'Kharga–Asyut Highway & Abu Tartur Railway',
      type: 'railway',
      lat: 25.7335,
      lon: 30.4512,
    },
    scientificNotesAr:
      'يتبع حزام أبو محرك علاقة عكسية معروفة في الجيومورفولوجيا الريحية: كلما زاد ارتفاع الكثيب (18 م) انخفضت سرعته مقارنة بالكثبان الأصغر حجماً.',
    ...abuMuharikNorthGeom,
  },
  {
    id: 'kharga-baris-south-barchan',
    nameAr: 'كثيب جنوب باريس الهلالي — ممر درب الأربعين',
    nameEn: 'South Baris Barchan — Darb El-Arbaeen Corridor',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية حارة وجافة (NNW)',
    windRegimeEn: 'Hot Arid NNW Winds',
    windwardSlopeDeg: 11.4,
    slipFaceDeg: 33.5,
    elevationBaseM: 74,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 24.6981, lon: 30.5866, crestHeightM: 10.6, hornWidthM: 148, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي سريع على السهل الحصوي جنوب واحة باريس.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 24.6967, lon: 30.587, crestHeightM: 11.0, hornWidthM: 154, morphologyProcess: 'migration', morphologyNoteAr: 'انزياح مطرد بمعدل ~14.5 م/سنة عبر أرضية مستوية صلبة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 24.6954, lon: 30.5874, crestHeightM: 11.4, hornWidthM: 159, morphologyProcess: 'horn_shift', morphologyNoteAr: 'استطالة طفيفة في القرن الغربي باتجاه محور درب الأربعين.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 24.694, lon: 30.5878, crestHeightM: 11.8, hornWidthM: 164, morphologyProcess: 'migration', morphologyNoteAr: 'ثبات معدل الزحف العالي فوق الصخر النوبي المكشوف.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 24.6928, lon: 30.5882, crestHeightM: 12.1, hornWidthM: 168, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب جبهة الانزلاق من محور طريق باريس – توشكى.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 3.8, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق باريس – توشكى (محور درب الأربعين)',
      nameEn: 'Baris–Toshka Highway',
      type: 'highway',
      lat: 24.6894,
      lon: 30.5892,
    },
    scientificNotesAr:
      'يعكس نطاق جنوب باريس أعلى معدلات زحف في جنوب الخارجة نتيجة انعدام الغطاء النباتي وانخفاض الاحتكاك السطحي على الرصيف الحصوي.',
    ...khargaBarisGeom,
  },
  {
    id: 'kharga-mahariq-oasis-barchan',
    nameAr: 'كثيب المحاريق الهلالي — شمال شرق الخارجة',
    nameEn: 'El-Mahariq Barchan — Northeast Kharga',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية منتظمة (NNW)',
    windRegimeEn: 'Consistent NNW Trade Winds',
    windwardSlopeDeg: 11.9,
    slipFaceDeg: 33.2,
    elevationBaseM: 84,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 25.5658, lon: 30.5902, crestHeightM: 13.8, hornWidthM: 186, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي منفصل عند المدخل الشمالي لمنخفض المحاريق.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 25.5646, lon: 30.5906, crestHeightM: 14.1, hornWidthM: 192, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر بمحاذاة الحافة الشرقية للسبخات.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 25.5635, lon: 30.591, crestHeightM: 14.5, hornWidthM: 199, morphologyProcess: 'accretion', morphologyNoteAr: 'التحام شريط رملي ثانوي بالجناح الشمالي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 25.5623, lon: 30.5914, crestHeightM: 14.9, hornWidthM: 206, morphologyProcess: 'migration', morphologyNoteAr: 'زحف بنحو ~12.8 م/سنة باتجاه 162°.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 25.5612, lon: 30.5918, crestHeightM: 15.2, hornWidthM: 212, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب من آبار الاستصلاح الشمالية بالمحاريق.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'آبار واستصلاح قرية المحاريق',
      nameEn: 'El-Mahariq Oasis Wells & Farms',
      type: 'oasis_wells',
      lat: 25.5572,
      lon: 30.5931,
    },
    scientificNotesAr:
      'موقع موثق في دراسات مراقبة واحة الخارجة التاريخية لقياس تداخل الكثبان مع آبار الري الارتوازية.',
    ...khargaMahariqGeom,
  },
  {
    id: 'dakhla-qasr-corridor',
    nameAr: 'ممر شرق القصر — واحة الداخلة',
    nameEn: 'East El-Qasr Dune Corridor — Dakhla',
    region: 'kharga_dakhla',
    morphology: 'transverse',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية متوسطة إلى قوية',
    windRegimeEn: 'N–NNW Moderate-Strong Winds',
    windwardSlopeDeg: 13.0,
    slipFaceDeg: 32.9,
    elevationBaseM: 112,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 25.719, lon: 28.912, crestHeightM: 9.8, hornWidthM: 310, morphologyProcess: 'coalescence', morphologyNoteAr: 'سلسلة كثبان مستعرضة قصيرة على الأطراف الشمالية لزمام القصر.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 25.7181, lon: 28.9124, crestHeightM: 10.4, hornWidthM: 325, morphologyProcess: 'migration', morphologyNoteAr: 'زحف متصل لواجهة الانزلاق باتجاه القنوات الزراعية.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 25.7172, lon: 28.9129, crestHeightM: 10.9, hornWidthM: 340, morphologyProcess: 'accretion', morphologyNoteAr: 'تشكل ألسنة رملية ثانوية على الحافة الجنوبية الشرقية.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 25.7164, lon: 28.9133, crestHeightM: 11.3, hornWidthM: 350, morphologyProcess: 'migration', morphologyNoteAr: 'تباطؤ جزئي أمام مصدات الرياح المزروعة على أطراف المزارع.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 25.7156, lon: 28.9137, crestHeightM: 11.7, hornWidthM: 360, morphologyProcess: 'coalescence', morphologyNoteAr: 'تراكم مستمر على الحافة المواجهة لطريق الداخلة – الفرافرة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'الأحزمة الزراعية وطريق الداخلة – القصر',
      nameEn: 'Dakhla Agricultural Belt & El-Qasr Road',
      type: 'agriculture',
      lat: 25.7124,
      lon: 28.9151,
    },
    scientificNotesAr:
      'يعكس ممر الداخلة تفاعل الكثبان المستعرضة مع الأحزمة الشجرية (Casuarina) التي تعدل ديناميكية وجه الانزلاق موضعياً.',
    ...dakhlaQasrGeom,
  },
  {
    id: 'dakhla-mut-west-barchan',
    nameAr: 'مجمع كثبان غرب موط — واحة الداخلة',
    nameEn: 'West Mut Barchan Cluster — Dakhla Oasis',
    region: 'kharga_dakhla',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية شمالية غربية نشطة (NNW)',
    windRegimeEn: 'Active NNW Winds',
    windwardSlopeDeg: 11.7,
    slipFaceDeg: 33.1,
    elevationBaseM: 108,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 25.4836, lon: 28.9169, crestHeightM: 12.0, hornWidthM: 162, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي متماثل شمال غرب زمام مدينة موط.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 25.4825, lon: 28.9173, crestHeightM: 12.4, hornWidthM: 168, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم نحو الأحواض الزراعية الغربية بمعدل ~11.8 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 25.4815, lon: 28.9176, crestHeightM: 12.8, hornWidthM: 174, morphologyProcess: 'horn_shift', morphologyNoteAr: 'تمدد طفيف في القرن الجنوبي الشرقي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 25.4804, lon: 28.9179, crestHeightM: 13.1, hornWidthM: 179, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم ثابت على هامش مزارع غرب موط.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 25.4795, lon: 28.9182, crestHeightM: 13.4, hornWidthM: 184, morphologyProcess: 'migration', morphologyNoteAr: 'حافة الانزلاق على مسافة ~330 م من الطريق الزراعي لغرب موط.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق ومزارع غرب موط (الداخلة)',
      nameEn: 'West Mut Farms & Access Road',
      type: 'agriculture',
      lat: 25.4767,
      lon: 28.9191,
    },
    scientificNotesAr:
      'يمثل أحد النطاقات الحساسة حول عاصمة الداخلة (موط) حيث تتطلب الكثبان المتقدمة تثبيتاً ميكانيكياً وبيولوجياً.',
    ...dakhlaMutGeom,
  },
  {
    id: 'dakhla-balat-transverse',
    nameAr: 'سلسلة كثبان بلاط المستعرضة — شرق الداخلة',
    nameEn: 'Balat Transverse Dune Chain — East Dakhla',
    region: 'kharga_dakhla',
    morphology: 'transverse',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية عالية الإمداد الرملي',
    windRegimeEn: 'Sand-Rich NNW Wind Corridor',
    windwardSlopeDeg: 13.2,
    slipFaceDeg: 32.7,
    elevationBaseM: 132,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 25.5767, lon: 29.2698, crestHeightM: 14.0, hornWidthM: 380, morphologyProcess: 'coalescence', morphologyNoteAr: 'سلسلة مستعرضة متصلة شمال قرية بلاط بالداخلة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 25.5758, lon: 29.2702, crestHeightM: 14.4, hornWidthM: 388, morphologyProcess: 'migration', morphologyNoteAr: 'حركة جماعية لوجه الانزلاق بمعدل ~9.8 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 25.575, lon: 29.2705, crestHeightM: 14.8, hornWidthM: 396, morphologyProcess: 'accretion', morphologyNoteAr: 'زيادة في سمك الغطاء الرملي عند المنحدر الخلفي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 25.5741, lon: 29.2709, crestHeightM: 15.1, hornWidthM: 404, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم منتظم نحو طريق الداخلة – الخارجة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 25.5734, lon: 29.2712, crestHeightM: 15.4, hornWidthM: 410, morphologyProcess: 'coalescence', morphologyNoteAr: 'تموجات متتالية نشطة تقترب من الحافة الشرقية لبلاط.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق الداخلة – الخارجة عند مدخل بلاط',
      nameEn: 'Dakhla–Kharga Highway at Balat',
      type: 'highway',
      lat: 25.5688,
      lon: 29.2731,
    },
    scientificNotesAr:
      'يوضح هذا القطاع انتقال الرمال من منحدرات هضبة أبو طرطور باتجاه الواحات عبر سلاسل مستعرضة متصلة.',
    ...dakhlaBalatGeom,
  },
  {
    id: 'gss-ain-dalla-seif',
    nameAr: 'كثبان عين دالة السيفية — بحر الرمال الأعظم',
    nameEn: 'Ain Dalla Linear Seif — Great Sand Sea',
    region: 'great_sand_sea',
    morphology: 'linear',
    windRegimeAr: 'نظام رياح ثنائي الاتجاه (شمالية غربية شتاءً وشمالية شرقية صيفاً)',
    windRegimeEn: 'Bidirectional Seasonal Wind Regime (NNW / NNE)',
    windwardSlopeDeg: 16.4,
    slipFaceDeg: 32.5,
    elevationBaseM: 175,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 27.314, lon: 26.824, crestHeightM: 42.0, lengthM: 18500, morphologyProcess: 'elongation', morphologyNoteAr: 'قمة سيفية متعرجة ممتدة بطول 18.5 كم بمحور NNW–SSE.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 18, sourceTier: 'curated_seed' },
      { year: 1995, lat: 27.3137, lon: 26.8241, crestHeightM: 42.4, lengthM: 18610, morphologyProcess: 'elongation', morphologyNoteAr: 'استطالة عند الطرف الجنوبي بمقدار ~110 م مع ثبات شبه كامل لجسم السيف الرئيسي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 14, sourceTier: 'curated_seed' },
      { year: 2005, lat: 27.3134, lon: 26.8242, crestHeightM: 42.8, lengthM: 18720, morphologyProcess: 'accretion', morphologyNoteAr: 'تذبذب فصلي لخط القمة (±12 م) دون زحف عرضي ملموس.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 9, sourceTier: 'curated_seed' },
      { year: 2015, lat: 27.3131, lon: 26.8243, crestHeightM: 43.1, lengthM: 18830, morphologyProcess: 'elongation', morphologyNoteAr: 'نمو طرفي متواصل بمعدل ~11 م/سنة في الذيل الجنوبي بينما يزحف المتن الرئيسي ~3.2 م/سنة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 27.3128, lon: 26.8244, crestHeightM: 43.5, lengthM: 18930, morphologyProcess: 'elongation', morphologyNoteAr: 'استمرار استطالة الذيل الرملي وتضخم الأكتاف الجانبية.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'مدق عين دالة – الفرافرة الصحراوي',
      nameEn: 'Ain Dalla – Farafra Desert Track',
      type: 'highway',
      lat: 27.302,
      lon: 26.831,
    },
    scientificNotesAr:
      'الكثبان السيفية العملاقة في بحر الرمال الأعظم ضخمة الكتلة (ارتفاع >40 م)؛ لذلك تكون حركتها العرضية بطيئة جداً بينما تتركز الديناميكية في استطالة الأطراف وتأرجح القمم.',
    geometry: {
      type: 'LineString',
      geometryTier: 'curated_seed',
      geometryLabelAr: 'خط قمة سيفي متعرج توضيحي (Curated Seed Geometry)',
      coordinates: [
        [26.8172, 27.3345],
        [26.8194, 27.3282],
        [26.8211, 27.3215],
        [26.8231, 27.3161],
        [26.8244, 27.3128],
        [26.8262, 27.3064],
        [26.8278, 27.2998],
        [26.8299, 27.2932],
      ],
    },
    crestLengthM: approxLineLengthM([
      [26.8172, 27.3345],
      [26.8194, 27.3282],
      [26.8211, 27.3215],
      [26.8231, 27.3161],
      [26.8244, 27.3128],
      [26.8262, 27.3064],
      [26.8278, 27.2998],
      [26.8299, 27.2932],
    ]),
  },
  {
    id: 'gss-central-mega-seif',
    nameAr: 'السيف المركزي العملاق — قلب بحر الرمال الأعظم',
    nameEn: 'Central Mega-Seif — Core Great Sand Sea',
    region: 'great_sand_sea',
    morphology: 'linear',
    windRegimeAr: 'نظام رياح ثنائي الاتجاه (شمالية غربية / شمالية شرقية)',
    windRegimeEn: 'Bidirectional NNW / NNE Regime',
    windwardSlopeDeg: 17.2,
    slipFaceDeg: 32.8,
    elevationBaseM: 198,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 26.2852, lon: 25.7816, crestHeightM: 58.0, lengthM: 32400, morphologyProcess: 'elongation', morphologyNoteAr: 'حافة سيفية عملاقة بارتفاع 58 م ضمن سلاسل الحوض المركزي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 18, sourceTier: 'curated_seed' },
      { year: 1995, lat: 26.2849, lon: 25.7817, crestHeightM: 58.2, lengthM: 32490, morphologyProcess: 'accretion', morphologyNoteAr: 'انزياح عرضي طفيف (<3.5 م/سنة) مع تذبذب خط القمة الحاد.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 14, sourceTier: 'curated_seed' },
      { year: 2005, lat: 26.2846, lon: 25.7818, crestHeightM: 58.5, lengthM: 32570, morphologyProcess: 'elongation', morphologyNoteAr: 'تمدد الذيل الجنوبي بامتداد الممر البين-كثيبي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 9, sourceTier: 'curated_seed' },
      { year: 2015, lat: 26.2843, lon: 25.7819, crestHeightM: 58.7, lengthM: 32645, morphologyProcess: 'elongation', morphologyNoteAr: 'ثبات البنية العميقة للجسم الرملي واستمرار النمو الطرفي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 26.284, lon: 25.782, crestHeightM: 59.0, lengthM: 32710, morphologyProcess: 'elongation', morphologyNoteAr: 'قمة سيفية متعرجة عالية الوضوح على صور Sentinel-2.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'مسار عبور بحر الرمال الأعظم (سيوة – الجلف)',
      nameEn: 'Great Sand Sea Overland Track',
      type: 'highway',
      lat: 26.262,
      lon: 25.79,
    },
    scientificNotesAr:
      'أحد أكبر الكثبان الطولية في الصحراء الشرقية الليبية–المصرية؛ يعكس توازناً طويل الأمد بين ذراعي الريح الموسميين.',
    ...gssCentralSeifGeom,
  },
  {
    id: 'gss-south-barchan-cluster',
    nameAr: 'مجمع هلاليات جنوب بحر الرمال الأعظم',
    nameEn: 'Southern Great Sand Sea Barchan Field',
    region: 'great_sand_sea',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية شرقية إلى شمالية جافة (NNE)',
    windRegimeEn: 'NNE–N Arid Trade Regime',
    windwardSlopeDeg: 11.8,
    slipFaceDeg: 33.1,
    elevationBaseM: 290,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 25.412, lon: 25.815, crestHeightM: 14.2, hornWidthM: 190, morphologyProcess: 'migration', morphologyNoteAr: 'حقل كثبان هلالية في الممر الفاصل بين الأطراف الجنوبية لبحر الرمال والجلف الكبير.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 25.4112, lon: 25.8147, crestHeightM: 14.5, hornWidthM: 195, morphologyProcess: 'migration', morphologyNoteAr: 'انحراف طفيف للمسار نحو الجنوب الغربي (195°) بتأثير طوبوغرافية الهضبة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 25.4105, lon: 25.8144, crestHeightM: 14.7, hornWidthM: 198, morphologyProcess: 'deflation', morphologyNoteAr: 'تذرية طفيفة في الجناح الشرقي وانفتاح زاوية القرون.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 25.4097, lon: 25.8141, crestHeightM: 15.0, hornWidthM: 204, morphologyProcess: 'migration', morphologyNoteAr: 'استقرار معدل الحركة عند ~8.9 م/سنة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 25.409, lon: 25.8138, crestHeightM: 15.2, hornWidthM: 209, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم منتظم على سطح الصخر الرملي النوبي المكشوف.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'نقطة مراقبة درب الجلف الكبير',
      nameEn: 'Gilf Kebir Corridor Track',
      type: 'highway',
      lat: 25.388,
      lon: 25.805,
    },
    scientificNotesAr:
      'يتغير اتجاه الحركة هنا من SSE إلى SSW مقارنة بالواحات الشرقية، مما يؤكد انعطاف مجال الرياح السائدة غرب بحر الرمال الأعظم.',
    ...gssSouthBarchanGeom,
  },
  {
    id: 'gss-abu-minqar-barchan',
    nameAr: 'ممر أبو منقار الهلالي — جنوب شرق بحر الرمال',
    nameEn: 'Abu Minqar Barchan Corridor — SE Great Sand Sea',
    region: 'great_sand_sea',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية منتظمة (NNW)',
    windRegimeEn: 'NNW Corridor Winds',
    windwardSlopeDeg: 11.6,
    slipFaceDeg: 33.3,
    elevationBaseM: 162,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 26.4864, lon: 27.6469, crestHeightM: 12.6, hornWidthM: 170, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي منفرد على مدخل واحة أبو منقار.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 26.4854, lon: 27.6473, crestHeightM: 13.0, hornWidthM: 176, morphologyProcess: 'migration', morphologyNoteAr: 'زحف منتظم بمحاذاة الطريق الصحراوي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 26.4844, lon: 27.6477, crestHeightM: 13.4, hornWidthM: 182, morphologyProcess: 'horn_shift', morphologyNoteAr: 'انحراف طفيف في القرن الغربي باتجاه طريق الفرافرة.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 26.4833, lon: 27.6481, crestHeightM: 13.8, hornWidthM: 188, morphologyProcess: 'migration', morphologyNoteAr: 'معدل زحف ~11.8 م/سنة عبر السهل الكربوناتي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 26.4824, lon: 27.6485, crestHeightM: 14.1, hornWidthM: 194, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر شمال شرق مزارع أبو منقار.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق ومزارع واحة أبو منقار',
      nameEn: 'Abu Minqar Oasis Road & Farms',
      type: 'agriculture',
      lat: 26.4778,
      lon: 27.6502,
    },
    scientificNotesAr:
      'يربط ممر أبو منقار بين الأطراف الشرقية لبحر الرمال الأعظم ومنخفض الفرافرة عبر كثبان هلالية عالية الانتظام.',
    ...gssAbuMinqarGeom,
  },
  {
    id: 'farafra-qarawin-belt',
    nameAr: 'نطاق سهل قروين — شرق بحر رمال الفرافرة',
    nameEn: 'Qarawin Plain Belt — East Farafra Sand Sea',
    region: 'farafra',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية غربية موسمية نشطة (NW–NNW)',
    windRegimeEn: 'Active NW–NNW Seasonal Winds',
    windwardSlopeDeg: 11.2,
    slipFaceDeg: 33.2,
    elevationBaseM: 82,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 27.148, lon: 28.214, crestHeightM: 10.4, hornWidthM: 138, morphologyProcess: 'migration', morphologyNoteAr: 'كثبان هلالية سريعة على الحافة الشرقية لبحر رمال الفرافرة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 27.1471, lon: 28.2146, crestHeightM: 11.0, hornWidthM: 146, morphologyProcess: 'migration', morphologyNoteAr: 'انزياح مطرد نحو الجنوب الشرقي باتجاه محور الاستصلاح.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 27.1462, lon: 28.2152, crestHeightM: 11.5, hornWidthM: 151, morphologyProcess: 'horn_shift', morphologyNoteAr: 'عدم تماثل واضح في القرون مع تسارع القرن الغربي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 27.1453, lon: 28.2158, crestHeightM: 12.1, hornWidthM: 158, morphologyProcess: 'migration', morphologyNoteAr: 'معدل زحف مرصود ~11.6 م/سنة عبر صور Sentinel-2.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 27.1445, lon: 28.2164, crestHeightM: 12.6, hornWidthM: 165, morphologyProcess: 'coalescence', morphologyNoteAr: 'تلاحم جانبي وبداية تحول موضعي إلى سلسلة مستعرضة قصيرة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق الفرافرة – البحرية ومشروع سهل قروين',
      nameEn: 'Farafra–Bahariya Road & Qarawin Project',
      type: 'highway',
      lat: 27.1415,
      lon: 28.2185,
    },
    scientificNotesAr:
      'تمثل حافة سهل قروين نقطة احتكاك مباشرة بين زحف الرمال ومشاريع الاستصلاح الجديدة في الفرافرة.',
    ...farafraQarawinGeom,
  },
  {
    id: 'farafra-linear-ridge',
    nameAr: 'حافة غرد شرق الفرافرة الطولية',
    nameEn: 'East Farafra Linear Ghard Ridge',
    region: 'farafra',
    morphology: 'linear',
    windRegimeAr: 'رياح متناوبة شمالية غربية وجنوبية غربية',
    windRegimeEn: 'Seasonal NW / SW Wind Regime',
    windwardSlopeDeg: 15.5,
    slipFaceDeg: 32.0,
    elevationBaseM: 118,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 26.862, lon: 28.41, crestHeightM: 28.5, lengthM: 11200, morphologyProcess: 'elongation', morphologyNoteAr: 'قمة طولية ممتدة على الحافة الشرقية لمنخفض الفرافرة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 26.8617, lon: 28.4102, crestHeightM: 28.8, lengthM: 11260, morphologyProcess: 'elongation', morphologyNoteAr: 'تطور تموجات ثانوية على السطح الجانبي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 26.8614, lon: 28.4104, crestHeightM: 29.0, lengthM: 11310, morphologyProcess: 'accretion', morphologyNoteAr: 'استقرار نسبي في الموقع الأفقي مع تراكم فوق القمة.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 26.8611, lon: 28.4106, crestHeightM: 29.3, lengthM: 11365, morphologyProcess: 'elongation', morphologyNoteAr: 'امتداد طولي مستمر للطرف الجنوبي بمعدل ~5.5 م/سنة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 26.8608, lon: 28.4108, crestHeightM: 29.6, lengthM: 11415, morphologyProcess: 'elongation', morphologyNoteAr: 'تحول جزئي في النهاية الجنوبية إلى تفرعات سيفية دقيقة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'محور الفرافرة – ديروط',
      nameEn: 'Farafra–Dairut Axis',
      type: 'highway',
      lat: 26.842,
      lon: 28.425,
    },
    scientificNotesAr:
      'يوضح هذا الغرد الطولي التباين في السرعة بين الكثبان السيفية العميقة والكثبان الهلالية المجاورة في نفس الإقليم.',
    ...farafraLinearGeom,
  },
  {
    id: 'farafra-white-desert-barchan',
    nameAr: 'كثيب أطراف الصحراء البيضاء — شمال الفرافرة',
    nameEn: 'White Desert Margin Barchan — North Farafra',
    region: 'farafra',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية غربية جافة (NW–NNW)',
    windRegimeEn: 'Dry NW–NNW Winds',
    windwardSlopeDeg: 11.4,
    slipFaceDeg: 33.1,
    elevationBaseM: 94,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 27.2775, lon: 28.0806, crestHeightM: 9.2, hornWidthM: 132, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي على الحافة الطباشيرية البيضاء شمال الفرافرة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 27.2766, lon: 28.0811, crestHeightM: 9.6, hornWidthM: 138, morphologyProcess: 'migration', morphologyNoteAr: 'حركة منتظمة فوق السطح الطباشيري الأملس.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 27.2757, lon: 28.0816, crestHeightM: 10.0, hornWidthM: 145, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم بمعدل ~10.8 م/سنة باتجاه الجنوب الشرقي.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 27.2749, lon: 28.0821, crestHeightM: 10.4, hornWidthM: 151, morphologyProcess: 'horn_shift', morphologyNoteAr: 'تطابق طيفي عالٍ للرمال الذهبية فوق الخلفية الطباشيرية.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 27.2742, lon: 28.0825, crestHeightM: 10.7, hornWidthM: 158, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب واضح من طريق الفرافرة – الواحات البحرية.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق الفرافرة – الواحات البحرية (قطاع الصحراء البيضاء)',
      nameEn: 'Farafra–Bahariya Highway (White Desert)',
      type: 'highway',
      lat: 27.2708,
      lon: 28.0844,
    },
    scientificNotesAr:
      'يبرز التباين الطيفي الشديد بين الرمال الكوارتزية الصفراء والطباشير الأبيض في هذا الموقع وضوح حدود الزحف الفضائية.',
    ...farafraWhiteGeom,
  },
  {
    id: 'farafra-abu-minqar-sheet',
    nameAr: 'فرشة سهل أبو منقار الرملية — جنوب الفرافرة',
    nameEn: 'South Farafra Sand Sheet — Abu Minqar Fringe',
    region: 'farafra',
    morphology: 'sand_sheet',
    windRegimeAr: 'رياح شمالية غربية إلى شمالية متوسطة (NNW)',
    windRegimeEn: 'Moderate NNW Regime',
    windwardSlopeDeg: 4.8,
    slipFaceDeg: 17.5,
    elevationBaseM: 104,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 26.6442, lon: 27.8439, crestHeightM: 3.6, hornWidthM: 610, morphologyProcess: 'deflation', morphologyNoteAr: 'فرشة رملية منبسطة على الهامش الجنوبي لبحر رمال الفرافرة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 18, sourceTier: 'curated_seed' },
      { year: 1995, lat: 26.6436, lon: 27.8442, crestHeightM: 3.8, hornWidthM: 620, morphologyProcess: 'accretion', morphologyNoteAr: 'إعادة توزيع سطحي وتمدد تدريجي للحافة الجنوبية.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 14, sourceTier: 'curated_seed' },
      { year: 2005, lat: 26.643, lon: 27.8445, crestHeightM: 4.0, hornWidthM: 635, morphologyProcess: 'migration', morphologyNoteAr: 'زحف الجبهة الرملية بمعدل ~6.8 م/سنة.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 9, sourceTier: 'curated_seed' },
      { year: 2015, lat: 26.6425, lon: 27.8448, crestHeightM: 4.2, hornWidthM: 645, morphologyProcess: 'accretion', morphologyNoteAr: 'نمو تموجات سطحية واسعة في النطاق الجنوبي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5.5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 26.642, lon: 27.845, crestHeightM: 4.4, hornWidthM: 655, morphologyProcess: 'accretion', morphologyNoteAr: 'تراكم متواصل شمال طريق الفرافرة – الداخلة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4.5, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'محور الفرافرة – الداخلة الزراعي',
      nameEn: 'Farafra–Dakhla Agricultural Corridor',
      type: 'agriculture',
      lat: 26.634,
      lon: 27.849,
    },
    scientificNotesAr:
      'فرشة رملية واسعة منخفضة الارتفاع تعمل كمصدر تغذية رملية للحقول الزراعية في جنوب منخفض الفرافرة.',
    ...farafraSouthSheetGeom,
  },
  {
    id: 'siwa-shali-star',
    nameAr: 'تجمع النجميات — جنوب بحيرة سيوة',
    nameEn: 'South Siwa Star Dune Complex',
    region: 'siwa',
    morphology: 'star',
    windRegimeAr: 'رياح متعددة الاتجاهات (بحرية متوسطية + خماسينية جنوبية غربية)',
    windRegimeEn: 'Multidirectional Mediterranean & Khamsin Winds',
    windwardSlopeDeg: 18.5,
    slipFaceDeg: 33.5,
    elevationBaseM: -12,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 29.105, lon: 25.542, crestHeightM: 34.0, hornWidthM: 410, morphologyProcess: 'accretion', morphologyNoteAr: 'كثيب نجمي رباعي الأذرع على الحافة الجنوبية لسبخة سيوة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 29.1048, lon: 25.5421, crestHeightM: 34.9, hornWidthM: 422, morphologyProcess: 'accretion', morphologyNoteAr: 'نمو رأسي (+0.9 م) مع تذبذب الذراع الشمالية الشرقية دون هجرة أفقية كبيرة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 29.1046, lon: 25.5422, crestHeightM: 35.6, hornWidthM: 430, morphologyProcess: 'horn_shift', morphologyNoteAr: 'إعادة توجيه الأذرع الثانوية استجابة لدورات الخماسين الربيعية.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 29.1045, lon: 25.5423, crestHeightM: 36.2, hornWidthM: 438, morphologyProcess: 'accretion', morphologyNoteAr: 'تراكم عمودي متواصل ومعدل إزاحة صافية منخفض (~1.6 م/سنة).', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 29.1043, lon: 25.5424, crestHeightM: 36.8, hornWidthM: 445, morphologyProcess: 'accretion', morphologyNoteAr: 'ارتفاع القمة المركزية إلى 36.8 م مع امتداد أذرع رملية متفرعة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'آبار وبساتين النخيل — جنوب شالي (سيوة)',
      nameEn: 'South Shali Palm Groves & Oasis Wells',
      type: 'oasis_wells',
      lat: 29.115,
      lon: 25.535,
    },
    scientificNotesAr:
      'الكثبان النجمية في أطراف سيوة تتسم بثبات نسبي في الموقع مقارنة بالهلاليات، لأن الرياح المتعاكسة تعيد تدوير الرمال عمودياً نحو القمة المركزية.',
    geometry: {
      type: 'Polygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: 'مضلع كثيب نجمي رباعي الأذرع توضيحي (Curated Seed Geometry)',
      coordinates: [
        [
          [25.5426, 29.1063],
          [25.543, 29.1049],
          [25.5446, 29.1045],
          [25.5432, 29.1038],
          [25.5423, 29.1023],
          [25.5418, 29.1037],
          [25.5401, 29.1042],
          [25.5417, 29.1048],
          [25.5426, 29.1063],
        ],
      ],
    },
    areaM2: approxAreaM2FromRing([
      [25.5426, 29.1063],
      [25.543, 29.1049],
      [25.5446, 29.1045],
      [25.5432, 29.1038],
      [25.5423, 29.1023],
      [25.5418, 29.1037],
      [25.5401, 29.1042],
      [25.5417, 29.1048],
      [25.5426, 29.1063],
    ]),
    crestLengthM: approxLineLengthM([
      [25.5426, 29.1063],
      [25.543, 29.1049],
      [25.5446, 29.1045],
      [25.5432, 29.1038],
      [25.5423, 29.1023],
      [25.5418, 29.1037],
      [25.5401, 29.1042],
      [25.5417, 29.1048],
      [25.5426, 29.1063],
    ]),
  },
  {
    id: 'siwa-zeitun-linear-ridge',
    nameAr: 'كثيب شرق الزيتون السيفي — أطراف سيوة الشرقية',
    nameEn: 'East Zeitun Linear Seif — East Siwa',
    region: 'siwa',
    morphology: 'linear',
    windRegimeAr: 'رياح شمالية غربية وبحرية متناوبة (NW / WNW)',
    windRegimeEn: 'Alternating NW / WNW Winds',
    windwardSlopeDeg: 15.8,
    slipFaceDeg: 32.4,
    elevationBaseM: -4,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 29.1394, lon: 25.7911, crestHeightM: 26.2, lengthM: 12400, morphologyProcess: 'elongation', morphologyNoteAr: 'حافة سيفية ممتدة جنوب شرق سبخة الزيتون.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 16, sourceTier: 'curated_seed' },
      { year: 1995, lat: 29.139, lon: 25.7914, crestHeightM: 26.5, lengthM: 12465, morphologyProcess: 'elongation', morphologyNoteAr: 'تطاول بطيء في الطرف الجنوبي الشرقي بمعدل ~4.5 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 13, sourceTier: 'curated_seed' },
      { year: 2005, lat: 29.1387, lon: 25.7916, crestHeightM: 26.8, lengthM: 12525, morphologyProcess: 'accretion', morphologyNoteAr: 'تذبذب فصلي لخط القمة مع استقرار الكتلة القاعدية.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 29.1383, lon: 25.7918, crestHeightM: 27.1, lengthM: 12585, morphologyProcess: 'elongation', morphologyNoteAr: 'استمرار النمو الطولي بموازاة الحافة الشمالية لبحر الرمال.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 29.138, lon: 25.792, crestHeightM: 27.4, lengthM: 12640, morphologyProcess: 'elongation', morphologyNoteAr: 'تفرعات ثانوية في الطرف الجنوبي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'مزارع وبحيرات شرق الزيتون (سيوة)',
      nameEn: 'East Zeitun Farms & Oasis Lakes',
      type: 'oasis_wells',
      lat: 29.164,
      lon: 25.775,
    },
    scientificNotesAr:
      'يمثل الحد الانتقالي بين السبخات المالحة في شرق سيوة والقمم الطولية الشمالية لبحر الرمال الأعظم.',
    ...siwaZeitunGeom,
  },
  {
    id: 'siwa-maragi-barchan',
    nameAr: 'كثيب المراقي الهلالي — غرب واحة سيوة',
    nameEn: 'El-Maragi Barchan — West Siwa Oasis',
    region: 'siwa',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية غربية سائدة (NW)',
    windRegimeEn: 'Prevailing NW Winds',
    windwardSlopeDeg: 11.6,
    slipFaceDeg: 33.0,
    elevationBaseM: -14,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 29.2206, lon: 25.3098, crestHeightM: 8.8, hornWidthM: 146, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي متوسط الحجم على الحافة الغربية لمنخفض المراقي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 29.2199, lon: 25.3104, crestHeightM: 9.2, hornWidthM: 154, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر بمعدل ~9.2 م/سنة نحو الجنوب الشرقي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 29.2193, lon: 25.3109, crestHeightM: 9.5, hornWidthM: 162, morphologyProcess: 'horn_shift', morphologyNoteAr: 'انثناء طفيف في القرن الجنوبي قرب حدود السبخة.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 29.2186, lon: 25.3115, crestHeightM: 9.9, hornWidthM: 169, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب واضح من طريق المراقي – سيوة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 29.218, lon: 25.312, crestHeightM: 10.2, hornWidthM: 176, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مباشر نحو البساتين الغربية لقرية المراقي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق وبساتين نخيل قرية المراقي (سيوة)',
      nameEn: 'El-Maragi Palm Groves & Road',
      type: 'oasis_wells',
      lat: 29.2148,
      lon: 25.3145,
    },
    scientificNotesAr:
      'يعكس نشاط الرمال القادم من الهضبة الغربية باتجاه العيون الطبيعية وبساتين غرب سيوة.',
    ...siwaMaragiGeom,
  },
  {
    id: 'north-sinai-bir-al-abd',
    nameAr: 'حزام بئر العبد — بالوظة الساحلي (شمال سيناء)',
    nameEn: 'Bir El-Abd – Baluza Transverse Belt',
    region: 'north_sinai',
    morphology: 'transverse',
    windRegimeAr: 'رياح متوسطية غربية وشمالية غربية (WNW–NW)',
    windRegimeEn: 'Mediterranean WNW–NW Coastal Winds',
    windwardSlopeDeg: 12.6,
    slipFaceDeg: 32.8,
    elevationBaseM: 22,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 30.985, lon: 32.882, crestHeightM: 14.8, hornWidthM: 480, morphologyProcess: 'migration', morphologyNoteAr: 'سلاسل مستعرضة شبه نشطة جنوب بحيرة البردويل.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 30.9844, lon: 32.8829, crestHeightM: 15.2, hornWidthM: 495, morphologyProcess: 'coalescence', morphologyNoteAr: 'زحف شرق-جنوب شرق بمحاذاة الممرات الساحلية.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 30.9839, lon: 32.8837, crestHeightM: 15.5, hornWidthM: 505, morphologyProcess: 'migration', morphologyNoteAr: 'انكماش الغطاء النباتي الطبيعي زاد من تعرض الحواف الأمامية للزحف.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 30.9833, lon: 32.8846, crestHeightM: 15.9, hornWidthM: 515, morphologyProcess: 'migration', morphologyNoteAr: 'زحف منتظم باتجاه 124° بمعدل ~10.4 م/سنة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 30.9828, lon: 32.8854, crestHeightM: 16.2, hornWidthM: 525, morphologyProcess: 'accretion', morphologyNoteAr: 'اقتراب جبهة الانزلاق إلى ~390 م من الطريق الدولي الساحلي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 3.5, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'الطريق الدولي الساحلي (القنطرة – العريش)',
      nameEn: 'North Sinai International Coastal Highway',
      type: 'highway',
      lat: 30.9809,
      lon: 32.8888,
    },
    scientificNotesAr:
      'يتأثر نطاق شمال سيناء برياح متوسطية غربية إلى شمالية غربية تجعل اتجاه الزحف أقرب إلى الشرق-الجنوب الشرقي مقارنة بالصحراء الغربية.',
    geometry: {
      type: 'MultiPolygon',
      geometryTier: 'curated_seed',
      geometryLabelAr: 'مضلعات حزام مستعرض توضيحية (Curated Seed Geometry)',
      coordinates: [
        [
          [
            [32.8832, 30.9845],
            [32.8844, 30.9838],
            [32.8839, 30.9822],
            [32.8828, 30.9818],
            [32.8825, 30.9833],
            [32.8832, 30.9845],
          ],
        ],
        [
          [
            [32.8861, 30.9838],
            [32.8873, 30.9831],
            [32.8869, 30.9814],
            [32.8857, 30.9811],
            [32.8854, 30.9827],
            [32.8861, 30.9838],
          ],
        ],
      ],
    },
    areaM2:
      approxAreaM2FromRing([
        [32.8832, 30.9845],
        [32.8844, 30.9838],
        [32.8839, 30.9822],
        [32.8828, 30.9818],
        [32.8825, 30.9833],
        [32.8832, 30.9845],
      ]) +
      approxAreaM2FromRing([
        [32.8861, 30.9838],
        [32.8873, 30.9831],
        [32.8869, 30.9814],
        [32.8857, 30.9811],
        [32.8854, 30.9827],
        [32.8861, 30.9838],
      ]),
  },
  {
    id: 'north-sinai-arish-sand-sheet',
    nameAr: 'فرشات وتموجات جنوب العريش — ممر رفح',
    nameEn: 'South El-Arish Sand Sheets & Ripples',
    region: 'north_sinai',
    morphology: 'sand_sheet',
    windRegimeAr: 'رياح ساحلية رطبة نسبياً متغيرة الاتجاه (NW / W)',
    windRegimeEn: 'Coastal NW / W Variable Regime',
    windwardSlopeDeg: 4.5,
    slipFaceDeg: 16.0,
    elevationBaseM: 45,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 31.028, lon: 33.892, crestHeightM: 3.2, hornWidthM: 750, morphologyProcess: 'deflation', morphologyNoteAr: 'فرشة رملية منبسطة ذات تموجات طولية وغطاء شجيري متناثر.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 18, sourceTier: 'curated_seed' },
      { year: 1995, lat: 31.0277, lon: 33.8925, crestHeightM: 3.5, hornWidthM: 765, morphologyProcess: 'accretion', morphologyNoteAr: 'توسع طفيف في الجبهة الشرقية وتراكم حول الشجيرات الصحراوية (Nebkha).', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 14, sourceTier: 'curated_seed' },
      { year: 2005, lat: 31.0274, lon: 33.893, crestHeightM: 3.7, hornWidthM: 780, morphologyProcess: 'deflation', morphologyNoteAr: 'إعادة تعبئة موضعية للرمال السطحية بسبب تراجع الرطوبة الصيفية.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 9, sourceTier: 'curated_seed' },
      { year: 2015, lat: 31.0271, lon: 33.8935, crestHeightM: 3.9, hornWidthM: 795, morphologyProcess: 'accretion', morphologyNoteAr: 'زحف جبهة الفرشة الرملية بمعدل ~5.7 م/سنة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 6, sourceTier: 'curated_seed' },
      { year: 2024, lat: 31.0268, lon: 33.894, crestHeightM: 4.1, hornWidthM: 810, morphologyProcess: 'accretion', morphologyNoteAr: 'تغطية جزئية لهوامش الأراضي البستانية غرب مطار العريش.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4.5, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'بساتين الزيتون وطريق العريش – الحسنة',
      nameEn: 'El-Arish Olive Orchards & Road',
      type: 'agriculture',
      lat: 31.0242,
      lon: 33.8982,
    },
    scientificNotesAr:
      'رغم انخفاض ارتفاع الفرشات الرملية (<5 م)، إلا أنها تشكل خطراً زاحفاً على الطرق السريعة ومناطق الاستزراع البستاني نتيجة سرعة تجدد تموجاتها السطحية.',
    ...arishSheetGeom,
  },
  {
    id: 'north-sinai-qantara-east-barchan',
    nameAr: 'كثيب شرق القنطرة الهلالي — ممر بالوظة الغربي',
    nameEn: 'East El-Qantara Barchan — West Baluza Corridor',
    region: 'north_sinai',
    morphology: 'barchan',
    windRegimeAr: 'رياح غربية شمالية غربية متوسطية (WNW)',
    windRegimeEn: 'Mediterranean WNW Coastal Regime',
    windwardSlopeDeg: 11.8,
    slipFaceDeg: 32.9,
    elevationBaseM: 18,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 30.8938, lon: 32.5142, crestHeightM: 11.4, hornWidthM: 162, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي ساحلي على مدخل ترعة السلام بشرق القناة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 30.8933, lon: 32.5152, crestHeightM: 11.8, hornWidthM: 168, morphologyProcess: 'migration', morphologyNoteAr: 'انزياح شرق–جنوب شرق بمعدل ~10.6 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 30.8929, lon: 32.5162, crestHeightM: 12.1, hornWidthM: 175, morphologyProcess: 'horn_shift', morphologyNoteAr: 'استطالة طفيفة في الجناح الجنوبي قرب أراضي الاستصلاح.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 30.8924, lon: 32.5171, crestHeightM: 12.5, hornWidthM: 182, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر بمحاذاة الطريق الدولي الساحلي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 30.892, lon: 32.518, crestHeightM: 12.8, hornWidthM: 188, morphologyProcess: 'migration', morphologyNoteAr: 'وصول جبهة الانزلاق إلى مسافة ~340 م من محور القنطرة–بالوظة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 3.8, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'محور ترعة السلام والطريق الساحلي (شرق القنطرة)',
      nameEn: 'El-Salam Canal & Coastal Road',
      type: 'agriculture',
      lat: 30.8904,
      lon: 32.5215,
    },
    scientificNotesAr:
      'موقع حيوي يوضح زحف الرمال نحو مشروع ترعة السلام ومزارع سهل الطينة غرب شمال سيناء.',
    ...qantaraEastGeom,
  },
  {
    id: 'oweinat-barchan-belt-1',
    nameAr: 'كثيب هلالي نشط — محور استصلاح شرق العوينات',
    nameEn: 'East Oweinat Active Barchan — Reclamation Corridor',
    region: 'east_oweinat',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية صحراوية قوية (N–NNW)',
    windRegimeEn: 'Strong Hyper-Arid N–NNW Trade Winds',
    windwardSlopeDeg: 11.1,
    slipFaceDeg: 33.6,
    elevationBaseM: 256,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32635 / UTM 35N)',
    epochs: [
      { year: 1984, lat: 22.5892, lon: 28.4609, crestHeightM: 14.2, hornWidthM: 196, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي سريع على السطح النوبي شرق العوينات.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 22.5878, lon: 28.4612, crestHeightM: 14.5, hornWidthM: 204, morphologyProcess: 'migration', morphologyNoteAr: 'زحف منتظم بمعدل ~14.8 م/سنة باتجاه الجنوب الجنوب الشرقي.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 22.5865, lon: 28.4615, crestHeightM: 14.9, hornWidthM: 211, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب من الدوائر الزراعية المروية بالري المحوري.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 22.5852, lon: 28.4618, crestHeightM: 15.2, hornWidthM: 218, morphologyProcess: 'horn_shift', morphologyNoteAr: 'ثبات المسار السمتي عند ~169° تحت تأثير الرياح التجارية المستمرة.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 22.584, lon: 28.462, crestHeightM: 15.5, hornWidthM: 224, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مباشر شمال طرق الخدمة الزراعية بشرق العوينات.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 3.8, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'دوائر الري المحوري ومحور شرق العوينات',
      nameEn: 'East Oweinat Center-Pivot Farms & Highway',
      type: 'agriculture',
      lat: 22.5792,
      lon: 28.463,
    },
    scientificNotesAr:
      'يمثل أقصى الامتداد الجنوبي لتيارات الرمال بالصحراء الغربية حيث تتفاعل الكثبان الهلالية مع المزارع الصحراوية الكبرى بشرق العوينات.',
    ...oweinatBeltGeom,
  },
  {
    id: 'toshka-spillway-barchan',
    nameAr: 'كثيب مفيض توشكى السريع — ممر الأربعين الجنوبي',
    nameEn: 'Toshka Spillway Fast Barchan — South Arbaeen',
    region: 'east_oweinat',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية حارة وجافة (N–NNW)',
    windRegimeEn: 'Hyper-Arid N–NNW Winds',
    windwardSlopeDeg: 10.9,
    slipFaceDeg: 33.4,
    elevationBaseM: 188,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 22.9178, lon: 30.9125, crestHeightM: 9.4, hornWidthM: 138, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي رشيق شمال منخفض مفيض توشكى.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 22.9162, lon: 30.9129, crestHeightM: 9.7, hornWidthM: 144, morphologyProcess: 'migration', morphologyNoteAr: 'انزياح سريع بمعدل ~16.4 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 22.9148, lon: 30.9133, crestHeightM: 10.0, hornWidthM: 150, morphologyProcess: 'migration', morphologyNoteAr: 'حركة منتظمة نحو محور ترعة الشيخ زايد.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 22.9133, lon: 30.9137, crestHeightM: 10.2, hornWidthM: 156, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر باتجاه 166° دون عوائق تضاريسية.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 22.912, lon: 30.914, crestHeightM: 10.5, hornWidthM: 162, morphologyProcess: 'migration', morphologyNoteAr: 'اقتراب واضح من طريق أبو سمبل – توشكى.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 3.5, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق أبو سمبل – توشكى ومشروع توشكى الزراعي',
      nameEn: 'Abu Simbel–Toshka Highway & Canal',
      type: 'highway',
      lat: 22.9082,
      lon: 30.915,
    },
    scientificNotesAr:
      'يوضح ارتفاع سرعة الزحف في الكثبان الهلالية الصغيرة (~10 م) المهددة لمحور النقل والمجاري المائية في توشكى.',
    ...toshkaSpillwayGeom,
  },
  {
    id: 'natrun-ghard-abu-muharik-north',
    nameAr: 'كثبان وادي النطرون — الحافة الغربية للدلتا',
    nameEn: 'Wadi El-Natrun Sand Sheet — West Delta Margin',
    region: 'west_nile_natrun',
    morphology: 'sand_sheet',
    windRegimeAr: 'رياح شمالية غربية متوسطية–صحراوية (NW)',
    windRegimeEn: 'NW Coastal–Desert Transition Winds',
    windwardSlopeDeg: 5.2,
    slipFaceDeg: 18.0,
    elevationBaseM: 32,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 30.3642, lon: 30.1656, crestHeightM: 4.1, hornWidthM: 490, morphologyProcess: 'deflation', morphologyNoteAr: 'فرشة رملية نشطة على الهامش الغربي لمنخفض وادي النطرون.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 18, sourceTier: 'curated_seed' },
      { year: 1995, lat: 30.3636, lon: 30.1662, crestHeightM: 4.3, hornWidthM: 500, morphologyProcess: 'accretion', morphologyNoteAr: 'زحف خفيف نحو الجنوب الشرقي بمعدل ~7.8 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 14, sourceTier: 'curated_seed' },
      { year: 2005, lat: 30.363, lon: 30.1668, crestHeightM: 4.5, hornWidthM: 508, morphologyProcess: 'accretion', morphologyNoteAr: 'تداخل موضعي مع أحزمة الاستزراع الجديدة.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 9, sourceTier: 'curated_seed' },
      { year: 2015, lat: 30.3625, lon: 30.1674, crestHeightM: 4.7, hornWidthM: 515, morphologyProcess: 'migration', morphologyNoteAr: 'انحسار نسبي للرمل المكشوف بفعل التشجير المحيطي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5.5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 30.362, lon: 30.168, crestHeightM: 4.9, hornWidthM: 520, morphologyProcess: 'accretion', morphologyNoteAr: 'بؤرة رملية متبقية محاذية لطريق القاهرة – الإسكندرية الصحراوي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4.5, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'طريق القاهرة – الإسكندرية الصحراوي ومزارع وادي النطرون',
      nameEn: 'Cairo–Alexandria Desert Highway & Natrun Farms',
      type: 'highway',
      lat: 30.3586,
      lon: 30.1715,
    },
    scientificNotesAr:
      'تمثل نطاق التداخل المباشر بين الرمال الغربية وأكبر شريان زراعي وصناعي على حافة الدلتا المصرية.',
    ...natrunGhardGeom,
  },
  {
    id: 'west-minya-quarry-barchan',
    nameAr: 'كثيب غرب المنيا الهلالي — حافة الهضبة الجيرية الغربية',
    nameEn: 'West Minya Barchan — Western Limestone Margin',
    region: 'west_nile_natrun',
    morphology: 'barchan',
    windRegimeAr: 'رياح شمالية إلى شمالية غربية سريعة (NNW)',
    windRegimeEn: 'Fast NNW Corridor Winds',
    windwardSlopeDeg: 11.7,
    slipFaceDeg: 33.2,
    elevationBaseM: 138,
    sourceTier: 'curated_seed',
    crsContext: 'WGS 84 (EPSG:32636 / UTM 36N)',
    epochs: [
      { year: 1984, lat: 28.1518, lon: 30.4805, crestHeightM: 11.0, hornWidthM: 135, morphologyProcess: 'migration', morphologyNoteAr: 'كثيب هلالي على الحافة الصحراوية غرب محافظة المنيا.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 15, sourceTier: 'curated_seed' },
      { year: 1995, lat: 28.1508, lon: 30.4809, crestHeightM: 11.3, hornWidthM: 141, morphologyProcess: 'migration', morphologyNoteAr: 'حركة جنوبية جنوب شرقية بمعدل ~11.4 م/سنة.', resolutionM: 30, sensorSource: 'Landsat 5 TM (30m)', uncertaintyM: 12, sourceTier: 'curated_seed' },
      { year: 2005, lat: 28.1498, lon: 30.4813, crestHeightM: 11.7, hornWidthM: 146, morphologyProcess: 'horn_shift', morphologyNoteAr: 'نمو وتطور واضح للقرنين على الحافة الجيرية.', resolutionM: 15, sensorSource: 'Landsat 7 ETM+ (15m)', uncertaintyM: 8, sourceTier: 'curated_seed' },
      { year: 2015, lat: 28.1489, lon: 30.4817, crestHeightM: 12.0, hornWidthM: 151, morphologyProcess: 'migration', morphologyNoteAr: 'تقدم مستمر باتجاه الطريق الصحراوي الغربي.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 5, sourceTier: 'curated_seed' },
      { year: 2024, lat: 28.148, lon: 30.482, crestHeightM: 12.3, hornWidthM: 156, morphologyProcess: 'migration', morphologyNoteAr: 'موضع حالي غرب مشروعات استصلاح غرب المنيا.', resolutionM: 10, sensorSource: 'Sentinel-2 MSI (10m)', uncertaintyM: 4, sourceTier: 'curated_seed' },
    ],
    nearestInfra: {
      nameAr: 'الطريق الصحراوي الغربي ومزارع غرب المنيا',
      nameEn: 'Western Desert Highway & West Minya Farms',
      type: 'highway',
      lat: 28.1436,
      lon: 30.4836,
    },
    scientificNotesAr:
      'يوضح مسار الإمداد الرملي المغذي لبداية حزام أبو محرك على الهضبة الغربية المحاذية لوادي النيل.',
    ...westMinyaBarchanGeom,
  },
];

// Geographic reference polygons for Egypt WGS84 vector base map ([lon, lat])
export const EGYPT_MAINLAND_POLY: [number, number][] = [
  [25.15, 31.65],
  [26.5, 31.5],
  [27.9, 31.25],
  [29.8, 31.2],
  [31.2, 31.55],
  [32.35, 31.28],
  [32.55, 29.95],
  [33.8, 28.05],
  [34.95, 26.15],
  [35.55, 24.15],
  [36.85, 22.0],
  [25.0, 22.0],
  [25.0, 29.1],
  [24.75, 30.2],
  [25.15, 31.65],
];

export const SINAI_POLY: [number, number][] = [
  [32.35, 31.28],
  [34.25, 31.32],
  [34.9, 29.5],
  [34.45, 28.45],
  [34.25, 27.75],
  [33.3, 28.4],
  [32.55, 29.95],
  [32.35, 31.28],
];

export const NILE_VALLEY_PATH: [number, number][] = [
  [31.35, 22.0],
  [32.88, 24.08],
  [32.64, 25.68],
  [32.71, 26.15],
  [31.7, 26.55],
  [31.18, 27.18],
  [30.75, 28.1],
  [31.1, 29.07],
  [31.24, 30.05],
];

export const NILE_DELTA_POLY: [number, number][] = [
  [31.24, 30.05],
  [29.92, 31.2],
  [31.1, 31.55],
  [32.25, 31.22],
  [31.24, 30.05],
];

export const QATTARA_POLY: [number, number][] = [
  [26.5, 30.2],
  [28.6, 30.4],
  [29.1, 29.7],
  [27.4, 29.3],
  [26.5, 29.7],
];

export const EGYPT_OASES: { nameAr: string; nameEn: string; lon: number; lat: number }[] = [
  { nameAr: 'واحة سيوة', nameEn: 'Siwa', lon: 25.519, lat: 29.203 },
  { nameAr: 'الواحات البحرية', nameEn: 'Bahariya', lon: 28.862, lat: 28.349 },
  { nameAr: 'واحة الفرافرة', nameEn: 'Farafra', lon: 27.968, lat: 27.058 },
  { nameAr: 'واحة الداخلة', nameEn: 'Dakhla', lon: 28.983, lat: 25.495 },
  { nameAr: 'واحة الخارجة', nameEn: 'Kharga', lon: 30.546, lat: 25.439 },
  { nameAr: 'شرق العوينات', nameEn: 'East Oweinat', lon: 28.46, lat: 22.58 },
  { nameAr: 'توشكى', nameEn: 'Toshka', lon: 30.92, lat: 22.91 },
  { nameAr: 'وادي النطرون', nameEn: 'Wadi El-Natrun', lon: 30.17, lat: 30.36 },
];

export const DESERT_HIGHWAYS: { nameAr: string; coords: [number, number][] }[] = [
  {
    nameAr: 'محور الواحات (أسيوط – الخارجة – الداخلة – الفرافرة – البحرية)',
    coords: [
      [31.18, 27.18],
      [30.55, 25.44],
      [29.0, 25.49],
      [27.97, 27.06],
      [28.86, 28.35],
      [31.1, 30.0],
    ],
  },
  {
    nameAr: 'محور الخارجة – باريس – درب الأربعين – توشكى',
    coords: [
      [30.55, 25.44],
      [30.51, 25.27],
      [30.6, 24.68],
      [30.92, 22.91],
    ],
  },
  {
    nameAr: 'محور شرق العوينات – توشكى',
    coords: [
      [28.46, 22.58],
      [30.92, 22.91],
      [31.6, 22.4],
    ],
  },
  {
    nameAr: 'محور سيوة – مطروح',
    coords: [
      [25.52, 29.2],
      [26.2, 30.1],
      [27.23, 31.35],
    ],
  },
  {
    nameAr: 'الطريق الصحراوي الغربي (القاهرة – وادي النطرون – المنيا)',
    coords: [
      [29.92, 31.2],
      [30.17, 30.36],
      [30.88, 29.5],
      [30.48, 28.15],
    ],
  },
  {
    nameAr: 'الطريق الدولي الساحلي – شمال سيناء',
    coords: [
      [32.35, 31.02],
      [32.88, 30.98],
      [33.8, 31.12],
      [34.24, 31.29],
    ],
  },
];
