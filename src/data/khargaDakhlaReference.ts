import { DuneEpoch, DuneGeometry, DuneMorphology, DuneSite, MorphologyProcess } from '../types/dune';
import { computeGeometryMetrics, latLonToUTM, projectPoint } from '../utils/geomorphology';

export const KHARGA_DAKHLA_DATASET_META = {
  titleAr: 'حزمة ممر الواحات الخارجة والداخلة المرجعية (10 مواقع)',
  titleEn: 'Literature-Calibrated Reference Dataset — Kharga/Dakhla Corridor',
  disclaimerAr:
    'مجموعة بيانات مرجعية معايرة بنطاقات الأدبيات الجيومورفولوجية المنشورة لممر أبو محرك وواحتي الخارجة والداخلة (معدلات زحف 8.9–17.4 م/سنة نحو الجنوب/الجنوب الشرقي/الجنوب الغربي)، وليست رصداً فضائياً أو أرضياً لحظياً حياً.',
  literatureBasisAr:
    'معايرة تأسيسية متوافقة مع نطاقات قياسات Landsat TM/ETM+ وSentinel-2 الموثقة في دراسات الصحراء الغربية المصرية (1984–2024)، مع ربط إحداثي بمحاور الطرق الأسفلتية والأراضي الزراعية والآبار.',
};

interface CorridorSeedSpec {
  id: string;
  nameAr: string;
  nameEn: string;
  morphology: DuneMorphology;
  targetLat: number;
  targetLon: number;
  rateMYr: number;
  azimuthDeg: number;
  crestHeight2024M: number;
  crestHeight1984M: number;
  hornWidthM?: number;
  lengthM?: number;
  windwardSlopeDeg: number;
  slipFaceDeg: number;
  elevationBaseM: number;
  windRegimeAr: string;
  windRegimeEn: string;
  infraNameAr: string;
  infraNameEn: string;
  infraType: 'highway' | 'oasis_wells' | 'agriculture' | 'railway';
  infraDistM: number;
  infraAzimuthDeg: number;
  notesAr: string;
  geomKind: 'barchan_poly' | 'transverse_poly' | 'linear_crest';
  geomScaleM: number;
}

function makeBarchanPolygon(
  centerLat: number,
  centerLon: number,
  azimuthDeg: number,
  scaleM: number
): [number, number][][] {
  // Construct crescent polygon oriented along azimuthDeg (horns pointing downwind)
  const backAz = (azimuthDeg + 180) % 360;
  const leftAz = (azimuthDeg + 90) % 360;
  const rightAz = (azimuthDeg + 270) % 360;

  const offsetPt = (alongM: number, crossM: number): [number, number] => {
    const p1 =
      alongM >= 0
        ? projectPoint(centerLat, centerLon, alongM, azimuthDeg)
        : projectPoint(centerLat, centerLon, Math.abs(alongM), backAz);
    const p2 =
      crossM >= 0
        ? projectPoint(p1.lat, p1.lon, crossM, leftAz)
        : projectPoint(p1.lat, p1.lon, Math.abs(crossM), rightAz);
    return [Number(p2.lon.toFixed(6)), Number(p2.lat.toFixed(6))];
  };

  const ring: [number, number][] = [
    offsetPt(-0.62 * scaleM, 0),
    offsetPt(-0.42 * scaleM, 0.55 * scaleM),
    offsetPt(0.15 * scaleM, 0.85 * scaleM),
    offsetPt(0.82 * scaleM, 0.72 * scaleM),
    offsetPt(0.28 * scaleM, 0.36 * scaleM),
    offsetPt(0.14 * scaleM, 0),
    offsetPt(0.28 * scaleM, -0.36 * scaleM),
    offsetPt(0.82 * scaleM, -0.72 * scaleM),
    offsetPt(0.15 * scaleM, -0.85 * scaleM),
    offsetPt(-0.42 * scaleM, -0.55 * scaleM),
    offsetPt(-0.62 * scaleM, 0),
  ];
  return [ring];
}

function makeTransversePolygon(
  centerLat: number,
  centerLon: number,
  azimuthDeg: number,
  scaleM: number
): [number, number][][] {
  const backAz = (azimuthDeg + 180) % 360;
  const leftAz = (azimuthDeg + 90) % 360;
  const rightAz = (azimuthDeg + 270) % 360;

  const offsetPt = (alongM: number, crossM: number): [number, number] => {
    const p1 =
      alongM >= 0
        ? projectPoint(centerLat, centerLon, alongM, azimuthDeg)
        : projectPoint(centerLat, centerLon, Math.abs(alongM), backAz);
    const p2 =
      crossM >= 0
        ? projectPoint(p1.lat, p1.lon, crossM, leftAz)
        : projectPoint(p1.lat, p1.lon, Math.abs(crossM), rightAz);
    return [Number(p2.lon.toFixed(6)), Number(p2.lat.toFixed(6))];
  };

  const ring: [number, number][] = [
    offsetPt(-0.32 * scaleM, -1.35 * scaleM),
    offsetPt(-0.22 * scaleM, -0.45 * scaleM),
    offsetPt(-0.38 * scaleM, 0.45 * scaleM),
    offsetPt(-0.26 * scaleM, 1.35 * scaleM),
    offsetPt(0.32 * scaleM, 1.25 * scaleM),
    offsetPt(0.18 * scaleM, 0.45 * scaleM),
    offsetPt(0.34 * scaleM, -0.45 * scaleM),
    offsetPt(0.24 * scaleM, -1.25 * scaleM),
    offsetPt(-0.32 * scaleM, -1.35 * scaleM),
  ];
  return [ring];
}

function makeLinearCrest(
  centerLat: number,
  centerLon: number,
  azimuthDeg: number,
  lengthM: number
): [number, number][] {
  const half = lengthM / 2;
  const backAz = (azimuthDeg + 180) % 360;
  const perpRight = (azimuthDeg + 90) % 360;

  const steps = [-1, -0.65, -0.3, 0, 0.35, 0.7, 1];
  const wigglesM = [0, 38, -28, 0, 34, -30, 12];

  return steps.map((f, idx) => {
    const dist = Math.abs(f) * half;
    const base =
      f >= 0
        ? projectPoint(centerLat, centerLon, dist, azimuthDeg)
        : projectPoint(centerLat, centerLon, dist, backAz);
    const w = wigglesM[idx];
    const pt =
      w >= 0
        ? projectPoint(base.lat, base.lon, w, perpRight)
        : projectPoint(base.lat, base.lon, Math.abs(w), (perpRight + 180) % 360);
    return [Number(pt.lon.toFixed(6)), Number(pt.lat.toFixed(6))];
  });
}

function buildSpecToSite(spec: CorridorSeedSpec): DuneSite {
  const epochYears = [1984, 1995, 2005, 2015, 2024];
  const sensors: Record<number, { res: number; unc: number; src: string }> = {
    1984: { res: 30, unc: 14, src: 'Landsat 5 TM Reference (30m)' },
    1995: { res: 30, unc: 11, src: 'Landsat 5 TM Reference (30m)' },
    2005: { res: 15, unc: 7.5, src: 'Landsat 7 ETM+ Pan Reference (15m)' },
    2015: { res: 10, unc: 4.5, src: 'Sentinel-2 MSI Reference (10m)' },
    2024: { res: 10, unc: 3.5, src: 'Sentinel-2 MSI Calibrated Reference (10m)' },
  };
  const processes: MorphologyProcess[] = [
    'migration',
    'horn_shift',
    'accretion',
    'migration',
    spec.morphology === 'linear' ? 'elongation' : 'migration',
  ];

  // Subtle realistic decadal azimuth fluctuation (±1.5 deg) while matching target 1984->2024 rate
  const epochs: DuneEpoch[] = epochYears.map((yr, idx) => {
    const yearsBack = 2024 - yr;
    const azJitter = idx === 0 || idx === 4 ? 0 : idx % 2 === 0 ? 1.2 : -1.1;
    const pos =
      yearsBack === 0
        ? { lat: spec.targetLat, lon: spec.targetLon }
        : projectPoint(
            spec.targetLat,
            spec.targetLon,
            spec.rateMYr * yearsBack,
            (spec.azimuthDeg + 180 + azJitter) % 360
          );
    const t = (yr - 1984) / 40;
    const h = spec.crestHeight1984M + (spec.crestHeight2024M - spec.crestHeight1984M) * t;

    return {
      year: yr,
      lat: Number(pos.lat.toFixed(6)),
      lon: Number(pos.lon.toFixed(6)),
      crestHeightM: Number(h.toFixed(1)),
      hornWidthM: spec.hornWidthM ? Math.round(spec.hornWidthM * (0.92 + 0.08 * t)) : undefined,
      lengthM: spec.lengthM ? Math.round(spec.lengthM * (0.96 + 0.04 * t)) : undefined,
      morphologyProcess: processes[idx],
      morphologyNoteAr:
        yr === 1984
          ? 'مرصد خط أساس مرجعي معاير بالأدبيات لممر الخارجة/الداخلة.'
          : yr === 2024
            ? `تقدم موثق ضمن نطاق الأدبيات (~${spec.rateMYr} م/سنة باتجاه ${spec.azimuthDeg}°).`
            : `حقبة مرجعية وسيطة بمعدل مقارب لمتوسط الممر (${spec.rateMYr} م/سنة).`,
      resolutionM: sensors[yr].res,
      sensorSource: sensors[yr].src,
      uncertaintyM: sensors[yr].unc,
      sourceTier: 'literature_reference',
    };
  });

  const geometry: DuneGeometry =
    spec.geomKind === 'linear_crest'
      ? {
          type: 'LineString',
          coordinates: makeLinearCrest(
            spec.targetLat,
            spec.targetLon,
            spec.azimuthDeg,
            spec.geomScaleM
          ),
          geometryTier: 'literature_reference',
          geometryLabelAr: 'خط قمة معاير بالأدبيات (Literature-Calibrated Crest)',
        }
      : spec.geomKind === 'transverse_poly'
        ? {
            type: 'Polygon',
            coordinates: makeTransversePolygon(
              spec.targetLat,
              spec.targetLon,
              spec.azimuthDeg,
              spec.geomScaleM
            ),
            geometryTier: 'literature_reference',
            geometryLabelAr: 'مضلع سلسلة مستعرضة معاير بالأدبيات (Literature-Calibrated Polygon)',
          }
        : {
            type: 'Polygon',
            coordinates: makeBarchanPolygon(
              spec.targetLat,
              spec.targetLon,
              spec.azimuthDeg,
              spec.geomScaleM
            ),
            geometryTier: 'literature_reference',
            geometryLabelAr: 'مضلع هلالي معاير بالأدبيات (Literature-Calibrated Polygon)',
          };

  const geomMetrics = computeGeometryMetrics(geometry);
  const infraPos = projectPoint(
    spec.targetLat,
    spec.targetLon,
    spec.infraDistM,
    spec.infraAzimuthDeg
  );
  const utm = latLonToUTM(spec.targetLat, spec.targetLon);

  return {
    id: spec.id,
    nameAr: spec.nameAr,
    nameEn: spec.nameEn,
    region: 'kharga_dakhla',
    morphology: spec.morphology,
    windRegimeAr: spec.windRegimeAr,
    windRegimeEn: spec.windRegimeEn,
    windwardSlopeDeg: spec.windwardSlopeDeg,
    slipFaceDeg: spec.slipFaceDeg,
    elevationBaseM: spec.elevationBaseM,
    sourceTier: 'literature_reference',
    crsContext: `WGS 84 (${utm.epsg} / UTM ${utm.zone}${utm.hemisphere})`,
    epochs,
    nearestInfra: {
      nameAr: spec.infraNameAr,
      nameEn: spec.infraNameEn,
      type: spec.infraType,
      lat: Number(infraPos.lat.toFixed(6)),
      lon: Number(infraPos.lon.toFixed(6)),
    },
    scientificNotesAr: spec.notesAr,
    geometry,
    areaM2: geomMetrics.areaM2 ?? undefined,
    crestLengthM: geomMetrics.crestLengthM ?? undefined,
  };
}

const KHARGA_DAKHLA_SPECS: CorridorSeedSpec[] = [
  {
    id: 'kd-ref-01',
    nameAr: 'كثيب شمال المنيرة الهلالي السريع — الخارجة',
    nameEn: 'North El-Mounira Fast Barchan — Kharga',
    morphology: 'barchan',
    targetLat: 25.5882,
    targetLon: 30.5425,
    rateMYr: 16.8,
    azimuthDeg: 162,
    crestHeight2024M: 8.6,
    crestHeight1984M: 7.4,
    hornWidthM: 122,
    windwardSlopeDeg: 10.8,
    slipFaceDeg: 33.4,
    elevationBaseM: 84,
    windRegimeAr: 'رياح شمالية شمالية غربية شديدة الاستمرارية (NNW)',
    windRegimeEn: 'Persistent Unimodal NNW Trade Winds',
    infraNameAr: 'طريق الخارجة – أسيوط الأسفلتي (كم 21 شمال الخارجة)',
    infraNameEn: 'Kharga–Asyut Asphalt Highway',
    infraType: 'highway',
    infraDistM: 285,
    infraAzimuthDeg: 163,
    notesAr:
      'كثيب هلالي منخفض الارتفاع (8.6 م) على المحور الشرقي لحزام أبو محرك شمال المنيرة؛ سرعته العالية (~16.8 م/سنة) تتوافق مع العلاقة العكسية الموثقة بين ارتفاع الكثيب ومعدل زحفه.',
    geomKind: 'barchan_poly',
    geomScaleM: 95,
  },
  {
    id: 'kd-ref-02',
    nameAr: 'كثيب المحاريق الهلالي المركب — شمال الخارجة',
    nameEn: 'El-Mahariq Compound Barchan — North Kharga',
    morphology: 'barchan',
    targetLat: 25.6765,
    targetLon: 30.489,
    rateMYr: 12.4,
    azimuthDeg: 165,
    crestHeight2024M: 15.4,
    crestHeight1984M: 13.8,
    hornWidthM: 196,
    windwardSlopeDeg: 12.1,
    slipFaceDeg: 33.6,
    elevationBaseM: 112,
    windRegimeAr: 'رياح شمالية شمالية غربية سائدة (NNW)',
    windRegimeEn: 'Unimodal NNW Corridor Winds',
    infraNameAr: 'خط سكة حديد فوسفات أبو طرطور ومحور الخارجة الشمالي',
    infraNameEn: 'Abu Tartur Railway & North Kharga Corridor',
    infraType: 'railway',
    infraDistM: 520,
    infraAzimuthDeg: 167,
    notesAr:
      'كثيب هلالي متوسط الكتلة بمنطقة المحاريق على الامتداد الجنوبي لأبو محرك؛ يزحف بنحو 12.4 م/سنة نحو الجنوب الجنوب الشرقي.',
    geomKind: 'barchan_poly',
    geomScaleM: 145,
  },
  {
    id: 'kd-ref-03',
    nameAr: 'كثيب شرق الشركة 8 الهلالي — حوض الخارجة',
    nameEn: 'East El-Sherka 8 Farms Barchan — Kharga',
    morphology: 'barchan',
    targetLat: 25.4924,
    targetLon: 30.5262,
    rateMYr: 15.2,
    azimuthDeg: 160,
    crestHeight2024M: 10.2,
    crestHeight1984M: 9.0,
    hornWidthM: 148,
    windwardSlopeDeg: 11.4,
    slipFaceDeg: 33.2,
    elevationBaseM: 64,
    windRegimeAr: 'رياح شمالية غربية قناة ممر الخارجة (NNW)',
    windRegimeEn: 'Kharga Depression NNW Channeled Winds',
    infraNameAr: 'أراضي استصلاح ومزارع الشركة 8 الزراعية بالخارجة',
    infraNameEn: 'El-Sherka 8 Agricultural Reclamation Farms',
    infraType: 'agriculture',
    infraDistM: 340,
    infraAzimuthDeg: 161,
    notesAr:
      'يواجه النطاق الشمالي لمزارع الشركة 8 بالخارجة مباشرة مع وجود هامش زمني حرج يستدعي مصدات رياح ميكانيكية وشجرية.',
    geomKind: 'barchan_poly',
    geomScaleM: 115,
  },
  {
    id: 'kd-ref-04',
    nameAr: 'غرد بولاق السيفي الطولي — جنوب الخارجة',
    nameEn: 'Bulaq Linear Seif Ridge — South Kharga',
    morphology: 'linear',
    targetLat: 25.192,
    targetLon: 30.529,
    rateMYr: 8.9,
    azimuthDeg: 168,
    crestHeight2024M: 23.8,
    crestHeight1984M: 22.1,
    lengthM: 2800,
    windwardSlopeDeg: 15.8,
    slipFaceDeg: 32.4,
    elevationBaseM: 52,
    windRegimeAr: 'رياح شمالية غربية رئيسية مع انحرافات جنوبية فصلية طفيفة',
    windRegimeEn: 'Dominant NNW with Seasonal Bidirectional Perturbations',
    infraNameAr: 'طريق الخارجة – باريس الأسفلتي (قطاع بولاق)',
    infraNameEn: 'Kharga–Baris Asphalt Highway (Bulaq Sector)',
    infraType: 'highway',
    infraDistM: 680,
    infraAzimuthDeg: 171,
    notesAr:
      'غرد طولي/سيفي مرتفع (~24 م) بمحاذاة قطاع بولاق؛ يتحرك طرفه الجنوبي واستطالته القمية بمعدل أبطأ نسبياً (~8.9 م/سنة) مقارنة بالكثبان الهلالية المجاورة.',
    geomKind: 'linear_crest',
    geomScaleM: 1850,
  },
  {
    id: 'kd-ref-05',
    nameAr: 'كثيب آبار بولاق الهلالي الصغير — الخارجة',
    nameEn: 'Bulaq Wells Fast Barchan — Kharga',
    morphology: 'barchan',
    targetLat: 25.1585,
    targetLon: 30.5385,
    rateMYr: 17.4,
    azimuthDeg: 163,
    crestHeight2024M: 7.8,
    crestHeight1984M: 6.9,
    hornWidthM: 108,
    windwardSlopeDeg: 10.5,
    slipFaceDeg: 33.1,
    elevationBaseM: 49,
    windRegimeAr: 'رياح شمالية شمالية غربية مسرعة عبر المنخفض (NNW)',
    windRegimeEn: 'Accelerated Depression-Floor NNW Winds',
    infraNameAr: 'آبار وبساتين النخيل — شرق بولاق',
    infraNameEn: 'East Bulaq Oasis Wells & Palm Groves',
    infraType: 'oasis_wells',
    infraDistM: 410,
    infraAzimuthDeg: 166,
    notesAr:
      'من أسرع الكثبان الفردية في قطاع جنوب الخارجة (~17.4 م/سنة) لصغر حجمه وانبساط أرض السبخة الجافة أمامه.',
    geomKind: 'barchan_poly',
    geomScaleM: 86,
  },
  {
    id: 'kd-ref-06',
    nameAr: 'كثيب مدخل باريس الشمالي الهلالي — جنوب الخارجة',
    nameEn: 'North Baris Approach Barchan — South Kharga',
    morphology: 'barchan',
    targetLat: 24.7145,
    targetLon: 30.594,
    rateMYr: 13.9,
    azimuthDeg: 171,
    crestHeight2024M: 11.9,
    crestHeight1984M: 10.6,
    hornWidthM: 160,
    windwardSlopeDeg: 11.9,
    slipFaceDeg: 33.3,
    elevationBaseM: 76,
    windRegimeAr: 'رياح شمالية إلى شمالية غربية (N–NNW)',
    windRegimeEn: 'N–NNW South Kharga Corridor Regime',
    infraNameAr: 'طريق الخارجة – باريس – درب الأربعين الأسفلتي',
    infraNameEn: 'Kharga–Baris–Darb El-Arbaein Highway',
    infraType: 'highway',
    infraDistM: 245,
    infraAzimuthDeg: 173,
    notesAr:
      'يميل اتجاه الزحف في جنوب باريس أكثر نحو الجنوب الصريح (171°) ويقترب بشكل مباشر من المحور الأسفلتي.',
    geomKind: 'barchan_poly',
    geomScaleM: 120,
  },
  {
    id: 'kd-ref-07',
    nameAr: 'كثيب ممر غرب موط الهلالي — واحة الداخلة',
    nameEn: 'West Mut Corridor Barchan — Dakhla',
    morphology: 'barchan',
    targetLat: 25.512,
    targetLon: 28.948,
    rateMYr: 14.6,
    azimuthDeg: 179,
    crestHeight2024M: 10.8,
    crestHeight1984M: 9.7,
    hornWidthM: 152,
    windwardSlopeDeg: 11.7,
    slipFaceDeg: 33.0,
    elevationBaseM: 104,
    windRegimeAr: 'رياح شمالية سائدة (N) منحرفة مع ممر الداخلة',
    windRegimeEn: 'Northerly Winds Channeled into Dakhla Oasis',
    infraNameAr: 'طريق الداخلة – شرق العوينات ومزارع موط الغربية',
    infraNameEn: 'Dakhla–Oweinat Road & West Mut Farms',
    infraType: 'agriculture',
    infraDistM: 390,
    infraAzimuthDeg: 181,
    notesAr:
      'يتحرك هذا الكثيب باتجاه الجنوب تقريباً (179°) وهو نموذج موثق لتهديد الطرق الزراعية غرب مدينة موط بالداخلة.',
    geomKind: 'barchan_poly',
    geomScaleM: 115,
  },
  {
    id: 'kd-ref-08',
    nameAr: 'كثيب شمال المعصرة – تيدة الهلالي — شرق الداخلة',
    nameEn: 'El-Maasara–Tineida Barchan — East Dakhla',
    morphology: 'barchan',
    targetLat: 25.546,
    targetLon: 29.198,
    rateMYr: 11.8,
    azimuthDeg: 174,
    crestHeight2024M: 14.5,
    crestHeight1984M: 13.1,
    hornWidthM: 184,
    windwardSlopeDeg: 12.3,
    slipFaceDeg: 33.4,
    elevationBaseM: 118,
    windRegimeAr: 'رياح شمالية إلى شمالية غربية معتدلة (N–NNW)',
    windRegimeEn: 'Moderate N–NNW Escarpment-Foot Winds',
    infraNameAr: 'طريق الخارجة – الداخلة الأسفلتي (قطاع المعصرة)',
    infraNameEn: 'Kharga–Dakhla Asphalt Highway (El-Maasara)',
    infraType: 'highway',
    infraDistM: 470,
    infraAzimuthDeg: 176,
    notesAr:
      'كثيب هلالي أسفل الحافة الجيرية الشمالية للداخلة؛ تتزايد خطورته على الطريق الواصل بين الداخلة والخارجة.',
    geomKind: 'barchan_poly',
    geomScaleM: 135,
  },
  {
    id: 'kd-ref-09',
    nameAr: 'سلسلة شرق بلاط المستعرضة — واحة الداخلة',
    nameEn: 'East Balat Transverse Ridge — Dakhla',
    morphology: 'transverse',
    targetLat: 25.568,
    targetLon: 29.346,
    rateMYr: 9.4,
    azimuthDeg: 184,
    crestHeight2024M: 13.2,
    crestHeight1984M: 12.0,
    hornWidthM: 340,
    windwardSlopeDeg: 13.1,
    slipFaceDeg: 32.7,
    elevationBaseM: 128,
    windRegimeAr: 'رياح شمالية إلى شمالية شرقية موسمية (N–NNE)',
    windRegimeEn: 'N–NNE Seasonal Wind Regime',
    infraNameAr: 'مزارع الاستصلاح وآبار شرق بلاط',
    infraNameEn: 'East Balat Reclamation Farms & Wells',
    infraType: 'agriculture',
    infraDistM: 760,
    infraAzimuthDeg: 188,
    notesAr:
      'سلسلة مستعرضة ناتجة عن التحام هلاليات شرق بلاط؛ تتجه جنوباً مع ميل طفيف للجنوب الغربي (184°).',
    geomKind: 'transverse_poly',
    geomScaleM: 140,
  },
  {
    id: 'kd-ref-10',
    nameAr: 'كثيب غرب الموهوب الهلالي — غرب الداخلة',
    nameEn: 'West El-Mawhoub Barchan — West Dakhla',
    morphology: 'barchan',
    targetLat: 25.731,
    targetLon: 28.768,
    rateMYr: 15.8,
    azimuthDeg: 191,
    crestHeight2024M: 9.5,
    crestHeight1984M: 8.3,
    hornWidthM: 138,
    windwardSlopeDeg: 11.3,
    slipFaceDeg: 33.1,
    elevationBaseM: 116,
    windRegimeAr: 'رياح شمالية شرقية/شمالية من هضبة الجلف – أبو منقار (NNE)',
    windRegimeEn: 'NNE–N West Dakhla Corridor Regime',
    infraNameAr: 'طريق الداخلة – الفرافرة الأسفلتي (نطاق الموهوب)',
    infraNameEn: 'Dakhla–Farafra Asphalt Highway (El-Mawhoub)',
    infraType: 'highway',
    infraDistM: 310,
    infraAzimuthDeg: 193,
    notesAr:
      'يعكس هذا الموقع الانحراف التدريجي لمتجهات الزحف نحو الجنوب الغربي (191°) كلما اتجهنا غرباً من الخارجة إلى غرب الداخلة.',
    geomKind: 'barchan_poly',
    geomScaleM: 105,
  },
];

export const KHARGA_DAKHLA_REFERENCE_SITES: DuneSite[] =
  KHARGA_DAKHLA_SPECS.map(buildSpecToSite);

export function buildKhargaDakhlaReferenceGeoJSON(): string {
  const features = KHARGA_DAKHLA_REFERENCE_SITES.map((site) => {
    const first = site.epochs[0];
    const last = site.epochs[site.epochs.length - 1];
    const spec = KHARGA_DAKHLA_SPECS.find((s) => s.id === site.id)!;

    return {
      type: 'Feature',
      properties: {
        id: site.id,
        nameAr: site.nameAr,
        nameEn: site.nameEn,
        region: site.region,
        morphology: site.morphology,
        sourceTier: 'literature_reference',
        baselineYear: first.year,
        year: last.year,
        annualRateMYr: spec.rateMYr,
        azimuthDeg: spec.azimuthDeg,
        crestHeightBaselineM: first.crestHeightM,
        crestHeightM: last.crestHeightM,
        resolutionM: last.resolutionM,
        uncertaintyM: last.uncertaintyM,
        sensorSource: last.sensorSource,
        windRegimeAr: site.windRegimeAr,
        windRegimeEn: site.windRegimeEn,
        windwardSlopeDeg: site.windwardSlopeDeg,
        slipFaceDeg: site.slipFaceDeg,
        elevationBaseM: site.elevationBaseM,
        infraNameAr: site.nearestInfra.nameAr,
        infraNameEn: site.nearestInfra.nameEn,
        infraType: site.nearestInfra.type,
        infraLat: site.nearestInfra.lat,
        infraLon: site.nearestInfra.lon,
        geometryLabelAr: site.geometry?.geometryLabelAr,
        epochs: site.epochs,
        notes: site.scientificNotesAr,
      },
      geometry: {
        type: site.geometry!.type,
        coordinates: site.geometry!.coordinates,
      },
    };
  });

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: 'Literature_Calibrated_Reference_Kharga_Dakhla_Corridor',
      metadata: {
        datasetLabel: KHARGA_DAKHLA_DATASET_META.titleEn,
        sourceTier: 'literature_reference',
        disclaimer:
          'Literature-Calibrated Reference Dataset — Kharga/Dakhla Corridor (NOT live sensor telemetry)',
        siteCount: features.length,
        crs: 'urn:ogc:def:crs:OGC:1.3:CRS84',
      },
      features,
    },
    null,
    2
  );
}

function escapeCsv(v: string | number | undefined): string {
  const s = v === undefined ? '' : String(v);
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export function buildKhargaDakhlaReferenceCSV(): string {
  const headers = [
    'id',
    'name_ar',
    'name_en',
    'region',
    'morphology',
    'lat',
    'lon',
    'baseline_year',
    'year',
    'rate_m_yr',
    'azimuth',
    'crest_height_m',
    'baseline_crest_height_m',
    'resolution_m',
    'uncertainty_m',
    'sensor',
    'infra_name',
    'infra_name_en',
    'infra_type',
    'infra_lat',
    'infra_lon',
    'source_tier',
    'notes',
  ];

  const rows = KHARGA_DAKHLA_REFERENCE_SITES.map((site) => {
    const first = site.epochs[0];
    const last = site.epochs[site.epochs.length - 1];
    const spec = KHARGA_DAKHLA_SPECS.find((s) => s.id === site.id)!;

    return [
      site.id,
      site.nameAr,
      site.nameEn,
      site.region,
      site.morphology,
      last.lat,
      last.lon,
      first.year,
      last.year,
      spec.rateMYr,
      spec.azimuthDeg,
      last.crestHeightM,
      first.crestHeightM,
      last.resolutionM,
      last.uncertaintyM,
      last.sensorSource,
      site.nearestInfra.nameAr,
      site.nearestInfra.nameEn,
      site.nearestInfra.type,
      site.nearestInfra.lat,
      site.nearestInfra.lon,
      'literature_reference',
      site.scientificNotesAr,
    ]
      .map(escapeCsv)
      .join(',');
  });

  return '\uFEFF' + [headers.join(','), ...rows].join('\n');
}
