/** Starting segments. Copied into the database at setup and edited there afterwards. */
export interface SegmentDefault {
  name: string;
  priorityWeight: number;
  services: string[];
  keywords: { en: string[]; ar: string[] };
  excludedKeywords: { en: string[]; ar: string[] };
  jobTitles: string[];
  criteria: string[];
  partnership: string;
  outreach: string;
}

export const NASAQ_SERVICES = [
  "Smart home automation",
  "Building automation",
  "Energy management",
  "Home cinema and entertainment",
  "Security and access control",
  "Networking and infrastructure",
  "Installation, commissioning and maintenance"
] as const;

export const DEFAULT_SEGMENTS: SegmentDefault[] = [
  {
    "name": "Interior design companies",
    "priorityWeight": 80,
    "services": [
      "Smart home automation",
      "Home cinema and entertainment",
      "Security and access control"
    ],
    "keywords": {
      "en": [
        "interior design company",
        "luxury interior designers",
        "villa interior design",
        "interior design studio"
      ],
      "ar": [
        "شركة تصميم داخلي",
        "تصميم داخلي فلل",
        "تصميم ديكور داخلي"
      ]
    },
    "excludedKeywords": {
      "en": [
        "course",
        "internship",
        "software"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Design director",
      "Project manager"
    ],
    "criteria": [
      "Designs villas or premium apartments",
      "Manages projects beyond concept stage"
    ],
    "partnership": "Automation partner for design projects, brought in before electrical layouts are fixed",
    "outreach": "Offer a technical review of one current project so lighting, shading and controls suit the design"
  },
  {
    "name": "Architecture and engineering consultants",
    "priorityWeight": 75,
    "services": [
      "Building automation",
      "Smart home automation",
      "Energy management"
    ],
    "keywords": {
      "en": [
        "architecture consultants",
        "engineering consultancy",
        "architectural design firm",
        "building design consultants"
      ],
      "ar": [
        "استشارات هندسية",
        "مكتب هندسي معماري",
        "استشاري هندسي"
      ]
    },
    "excludedKeywords": {
      "en": [
        "course",
        "software",
        "university"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Principal architect",
      "Technical director",
      "Project director"
    ],
    "criteria": [
      "Writes technical specifications",
      "Works on villas, residential or commercial buildings"
    ],
    "partnership": "Specification support and early design advice",
    "outreach": "Offer specification and budget guidance for automation packages"
  },
  {
    "name": "Luxury fit-out contractors",
    "priorityWeight": 80,
    "services": [
      "Smart home automation",
      "Building automation",
      "Home cinema and entertainment",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "luxury fit out company",
        "interior fit out contractor",
        "high end fit out",
        "turnkey fit out"
      ],
      "ar": [
        "شركة تشطيبات فاخرة",
        "مقاول تشطيبات داخلية",
        "أعمال التشطيب"
      ]
    },
    "excludedKeywords": {
      "en": [
        "tools",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Managing director",
      "Project director",
      "Procurement manager"
    ],
    "criteria": [
      "Delivers premium residential or hospitality projects"
    ],
    "partnership": "Specialist subcontractor for automation and AV",
    "outreach": "Offer fast pricing and a single point of responsibility for low-current works"
  },
  {
    "name": "General construction contractors",
    "priorityWeight": 55,
    "services": [
      "Building automation",
      "Smart home automation",
      "Security and access control",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "general contracting company",
        "building contractor",
        "construction company"
      ],
      "ar": [
        "شركة مقاولات عامة",
        "شركة مقاولات بناء"
      ]
    },
    "excludedKeywords": {
      "en": [
        "equipment rental",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Managing director",
      "Project manager",
      "Procurement manager"
    ],
    "criteria": [
      "Builds villas or buildings with low-current scope"
    ],
    "partnership": "Low-current and automation subcontractor",
    "outreach": "Ask which current projects have automation scope still unassigned"
  },
  {
    "name": "Villa construction companies",
    "priorityWeight": 85,
    "services": [
      "Smart home automation",
      "Security and access control",
      "Networking and infrastructure",
      "Home cinema and entertainment"
    ],
    "keywords": {
      "en": [
        "villa construction company",
        "villa contractor",
        "custom villa builders"
      ],
      "ar": [
        "شركة بناء فلل",
        "مقاول فلل",
        "مقاولات بناء الفلل"
      ]
    },
    "excludedKeywords": {
      "en": [
        "rent",
        "holiday"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Project manager",
      "Procurement manager"
    ],
    "criteria": [
      "Builds private villas",
      "Takes turnkey responsibility"
    ],
    "partnership": "Standard smart home package offered to villa owners",
    "outreach": "Show how pre-wiring at structure stage avoids later rework"
  },
  {
    "name": "Villa renovation companies",
    "priorityWeight": 80,
    "services": [
      "Smart home automation",
      "Energy management",
      "Security and access control"
    ],
    "keywords": {
      "en": [
        "villa renovation company",
        "home renovation contractor",
        "villa remodeling"
      ],
      "ar": [
        "ترميم فلل",
        "تجديد فلل",
        "صيانة وترميم المنازل"
      ]
    },
    "excludedKeywords": {
      "en": [
        "diy",
        "rent"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Project manager",
      "Operations director"
    ],
    "criteria": [
      "Renovates occupied or purchased villas"
    ],
    "partnership": "Retrofit automation that limits chasing and rewiring",
    "outreach": "Offer wireless and retrofit options suited to renovation timelines"
  },
  {
    "name": "MEP contractors",
    "priorityWeight": 70,
    "services": [
      "Building automation",
      "Energy management",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "MEP contractor",
        "electromechanical contractor",
        "MEP company"
      ],
      "ar": [
        "مقاول كهروميكانيك",
        "شركة أعمال كهروميكانيكية"
      ]
    },
    "excludedKeywords": {
      "en": [
        "course",
        "recruitment"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "MEP manager",
      "Technical director",
      "Procurement manager"
    ],
    "criteria": [
      "Delivers MEP packages with controls scope"
    ],
    "partnership": "Controls and automation specialist inside MEP packages",
    "outreach": "Offer design, programming and commissioning support for controls"
  },
  {
    "name": "Electrical contractors",
    "priorityWeight": 65,
    "services": [
      "Smart home automation",
      "Building automation",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "electrical contractor",
        "electrical installation company",
        "electromechanical works"
      ],
      "ar": [
        "مقاول كهرباء",
        "شركة تمديدات كهربائية"
      ]
    },
    "excludedKeywords": {
      "en": [
        "tools",
        "wholesale",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Electrical engineer",
      "Project manager"
    ],
    "criteria": [
      "Installs lighting and power in villas or buildings"
    ],
    "partnership": "Programming and commissioning partner",
    "outreach": "Offer to handle KNX or similar programming while they keep the installation"
  },
  {
    "name": "Property developers",
    "priorityWeight": 75,
    "services": [
      "Smart home automation",
      "Building automation",
      "Energy management",
      "Security and access control"
    ],
    "keywords": {
      "en": [
        "property developer",
        "real estate development company",
        "residential developer"
      ],
      "ar": [
        "شركة تطوير عقاري",
        "مطور عقاري"
      ]
    },
    "excludedKeywords": {
      "en": [
        "jobs",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Project director",
      "Technical director",
      "Procurement manager"
    ],
    "criteria": [
      "Has residential or mixed-use projects under way"
    ],
    "partnership": "Standard smart home specification across developments",
    "outreach": "Present a per-unit specification with clear cost and maintenance terms"
  },
  {
    "name": "Luxury real estate agencies",
    "priorityWeight": 45,
    "services": [
      "Smart home automation",
      "Home cinema and entertainment",
      "Security and access control"
    ],
    "keywords": {
      "en": [
        "luxury real estate agency",
        "luxury property brokers",
        "villa sales agency"
      ],
      "ar": [
        "وسيط عقارات فاخرة",
        "شركة عقارات فاخرة"
      ]
    },
    "excludedKeywords": {
      "en": [
        "course",
        "jobs"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Managing director",
      "Business development director"
    ],
    "criteria": [
      "Sells villas or premium homes"
    ],
    "partnership": "Referral agreement for new villa owners",
    "outreach": "Offer a move-in technology check for their buyers"
  },
  {
    "name": "Property management companies",
    "priorityWeight": 60,
    "services": [
      "Security and access control",
      "Energy management",
      "Networking and infrastructure",
      "Installation, commissioning and maintenance"
    ],
    "keywords": {
      "en": [
        "property management company",
        "building management company",
        "owners association management"
      ],
      "ar": [
        "شركة إدارة عقارات",
        "إدارة المباني"
      ]
    },
    "excludedKeywords": {
      "en": [
        "software",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Operations director",
      "Facilities manager",
      "Managing director"
    ],
    "criteria": [
      "Manages several buildings or villas"
    ],
    "partnership": "Access control and energy upgrades across a portfolio",
    "outreach": "Offer an energy and access audit of one building"
  },
  {
    "name": "Facilities management companies",
    "priorityWeight": 65,
    "services": [
      "Building automation",
      "Energy management",
      "Installation, commissioning and maintenance"
    ],
    "keywords": {
      "en": [
        "facilities management company",
        "building maintenance services",
        "integrated facilities management"
      ],
      "ar": [
        "شركة إدارة مرافق",
        "صيانة المباني"
      ]
    },
    "excludedKeywords": {
      "en": [
        "software",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Facilities manager",
      "Operations director",
      "Technical director"
    ],
    "criteria": [
      "Maintains buildings with BMS or controls"
    ],
    "partnership": "Specialist maintenance for BMS and controls",
    "outreach": "Offer a maintenance agreement for controls they subcontract today"
  },
  {
    "name": "Holiday home operators",
    "priorityWeight": 55,
    "services": [
      "Smart home automation",
      "Security and access control",
      "Energy management"
    ],
    "keywords": {
      "en": [
        "holiday home operator",
        "vacation rental management",
        "short term rental management"
      ],
      "ar": [
        "إدارة بيوت العطلات",
        "تأجير قصير الأجل"
      ]
    },
    "excludedKeywords": {
      "en": [
        "booking",
        "deals"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Operations director"
    ],
    "criteria": [
      "Operates many units"
    ],
    "partnership": "Remote access and energy control across units",
    "outreach": "Show savings from remote check-in and cooling control"
  },
  {
    "name": "Hotels and hospitality groups",
    "priorityWeight": 60,
    "services": [
      "Building automation",
      "Energy management",
      "Home cinema and entertainment",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "hotel management company",
        "hospitality group",
        "boutique hotel group"
      ],
      "ar": [
        "مجموعة فنادق",
        "شركة إدارة فنادق"
      ]
    },
    "excludedKeywords": {
      "en": [
        "booking",
        "deals",
        "offers",
        "reviews"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Technical director",
      "Operations director",
      "Procurement manager"
    ],
    "criteria": [
      "Operates or develops hotels"
    ],
    "partnership": "Guest room control and energy upgrades",
    "outreach": "Offer a pilot floor with measured energy results"
  },
  {
    "name": "Kitchen and furniture showrooms",
    "priorityWeight": 50,
    "services": [
      "Smart home automation",
      "Home cinema and entertainment"
    ],
    "keywords": {
      "en": [
        "luxury kitchen showroom",
        "bespoke kitchen company",
        "luxury furniture showroom"
      ],
      "ar": [
        "معرض مطابخ فاخرة",
        "معرض أثاث فاخر"
      ]
    },
    "excludedKeywords": {
      "en": [
        "used",
        "sale",
        "second hand"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Managing director",
      "Business development director"
    ],
    "criteria": [
      "Sells to villa owners",
      "Has a physical showroom"
    ],
    "partnership": "Showroom automation in exchange for referrals",
    "outreach": "Propose a working demonstration in their showroom"
  },
  {
    "name": "Landscape and swimming pool contractors",
    "priorityWeight": 55,
    "services": [
      "Smart home automation",
      "Energy management",
      "Security and access control"
    ],
    "keywords": {
      "en": [
        "landscaping company",
        "swimming pool contractor",
        "landscape design company"
      ],
      "ar": [
        "شركة تنسيق حدائق",
        "مقاول مسابح"
      ]
    },
    "excludedKeywords": {
      "en": [
        "supplies",
        "course"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Project manager"
    ],
    "criteria": [
      "Works on private villas"
    ],
    "partnership": "Outdoor lighting, irrigation and pool control",
    "outreach": "Offer to integrate outdoor systems into one control"
  },
  {
    "name": "Home cinema specialists",
    "priorityWeight": 50,
    "services": [
      "Home cinema and entertainment",
      "Networking and infrastructure",
      "Smart home automation"
    ],
    "keywords": {
      "en": [
        "home cinema installation",
        "home theater company",
        "audio visual integrator"
      ],
      "ar": [
        "سينما منزلية",
        "تركيب مسرح منزلي"
      ]
    },
    "excludedKeywords": {
      "en": [
        "tickets",
        "movie",
        "rental"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Founder",
      "Technical director"
    ],
    "criteria": [
      "Installs cinemas without full automation, or competes directly"
    ],
    "partnership": "Automation partner where they lack it. Check for competition first",
    "outreach": "Establish whether they offer automation before proposing to work together"
  },
  {
    "name": "Energy efficiency consultants",
    "priorityWeight": 55,
    "services": [
      "Energy management",
      "Building automation"
    ],
    "keywords": {
      "en": [
        "energy efficiency consultants",
        "energy audit company",
        "sustainability consultants buildings"
      ],
      "ar": [
        "استشارات كفاءة الطاقة",
        "تدقيق الطاقة"
      ]
    },
    "excludedKeywords": {
      "en": [
        "oil",
        "course",
        "jobs"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Managing director",
      "Technical director"
    ],
    "criteria": [
      "Audits or retrofits buildings"
    ],
    "partnership": "Implementation partner for controls measures",
    "outreach": "Offer to deliver the controls measures their audits recommend"
  },
  {
    "name": "Commercial office fit-out companies",
    "priorityWeight": 65,
    "services": [
      "Building automation",
      "Networking and infrastructure",
      "Security and access control",
      "Home cinema and entertainment"
    ],
    "keywords": {
      "en": [
        "office fit out company",
        "office interior contractor",
        "commercial fit out"
      ],
      "ar": [
        "تشطيب مكاتب",
        "تجهيز مكاتب"
      ]
    },
    "excludedKeywords": {
      "en": [
        "rent",
        "furniture rental"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Project director",
      "Project manager",
      "Procurement manager"
    ],
    "criteria": [
      "Delivers office projects"
    ],
    "partnership": "Meeting room, lighting and access control subcontractor",
    "outreach": "Offer a package for meeting rooms, lighting control and access"
  },
  {
    "name": "Smart building consultants",
    "priorityWeight": 45,
    "services": [
      "Building automation",
      "Energy management",
      "Networking and infrastructure"
    ],
    "keywords": {
      "en": [
        "smart building consultants",
        "building automation consultant",
        "BMS consultants"
      ],
      "ar": [
        "استشارات المباني الذكية",
        "أنظمة إدارة المباني"
      ]
    },
    "excludedKeywords": {
      "en": [
        "course",
        "jobs"
      ],
      "ar": [
        "وظائف"
      ]
    },
    "jobTitles": [
      "Technical director",
      "Principal consultant"
    ],
    "criteria": [
      "Specifies automation for clients"
    ],
    "partnership": "Installation partner for specified systems",
    "outreach": "Ask to be added to their list of installers"
  }
];
