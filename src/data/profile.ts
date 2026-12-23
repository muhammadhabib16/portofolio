export interface ProfileIdentity {
  nodeId: string;
  coordinatesTag: string;
  name: string;
  role: string;
  heroBio: string;
  statusLabel: string;
}

export interface ProjectCaseStudy {
  contextProblem: string;
  approachArchitecture: string;
  roleLabel: string;
  roleAndFocus: string;
  highlights: readonly string[];
}

export type CircledProjectIndex = '①' | '②' | '③' | '④';

export interface ProjectItem {
  slug: string;
  circledIndex: CircledProjectIndex;
  index: string;
  title: string;
  year: string;
  badge: string;
  featured: boolean;
  summary: string;
  tags: readonly [string, string, string];
  previewImage?: string;
  repoUrl?: string;
  liveUrl?: string;
  caseStudy: ProjectCaseStudy;
}

export interface ExperienceItem {
  period: string;
  role: string;
  organization: string;
  impact: string;
}

export interface ContactLinks {
  domain: string;
  domainLabel: string;
  github: string;
  githubHandle: string;
  email: string;
  linkedin: string;
  linkedinLabel: string;
}

export interface TechStackEntry {
  name: string;
  role: string;
}

export interface TechStackCategory {
  id: string;
  tabCode: string;
  shortLabel: string;
  title: string;
  jpLabel: string;
  sheetTheme:
    | 'folder-theme-deep'
    | 'folder-theme-white'
    | 'folder-theme-cyan'
    | 'folder-theme-indigo';
  focus: string;
  items: readonly TechStackEntry[];
}

export interface HonorHighlight {
  index: string;
  year: string;
  jpTag: string;
  title: string;
  context: string;
  accentClass: string;
}

export interface EducationAndNow {
  education: {
    degree: string;
    institution: string;
    location: string;
    focus: string;
  };
  nowBuilding: readonly string[];
}

export interface EngineeringNote {
  slug: string;
  index: string;
  code: string;
  date: string;
  readTime: string;
  jpTag: string;
  category: string;
  tabClass: 'folder-tab-indigo' | 'folder-tab-cyan' | 'folder-tab-yellow';
  title: string;
  excerpt: string;
  tags: readonly string[];
  sections: readonly {
    heading: string;
    body: readonly string[];
  }[];
  takeaways: readonly string[];
}

export const profileIdentity: ProfileIdentity = {
  nodeId: 'NODE://HABIBDEV',
  coordinatesTag: "0° 56' S · 100° 21' E // PADANG, ID",
  name: 'Muhammad Habib',
  role: 'Information Systems Student · Full-Stack & Systems Developer',
  heroBio:
    'Mahasiswa S1 Sistem Informasi Universitas Andalas yang merancang sistem web full-stack, aplikasi mobile offline-first, dan tooling AI local-first. Aktif sebagai Asisten Laboratorium di Laboratory of Systems Development (LSD) Unand dan mentor pengembangan perangkat lunak.',
  statusLabel: 'AVAILABLE FOR COLLABORATION',
};

export const projects: readonly ProjectItem[] = [
  {
    slug: 'siagapadang',
    circledIndex: '①',
    index: 'SYS://01_SIAGAPADANG',
    title: 'SiagaPadang',
    year: '2026',
    badge: 'Finalis GEMASTIK XIX · Software Development',
    featured: true,
    summary:
      'Aplikasi navigasi evakuasi tsunami offline-first berbasis graf jalan terprakomputasi untuk memandu warga Kota Padang menuju zona aman tanpa bergantung pada koneksi seluler.',
    tags: ['Android', 'Offline-First', 'Graph Routing'],
    // TODO: Isi previewImage (mis. '/images/siagapadang.webp') jika screenshot 16:10 sudah siap.
    repoUrl: 'https://github.com/muhammadhabib16',
    caseStudy: {
      contextProblem:
        'Saat gempa besar dan potensi tsunami terjadi di wilayah pesisir Padang, infrastruktur jaringan seluler berisiko lumpuh sehingga peta daring biasa tidak dapat diandalkan.',
      approachArchitecture:
        'Membangun sistem navigasi Android yang memprakomputasi graf jalan lokal (OSMnx/NetworkX pipeline) untuk pencarian rute evakuasi tercepat menuju shelter aman secara luring.',
      roleLabel: 'Outcome & Team',
      roleAndFocus:
        'Dikembangkan bersama tim AkuSukaProject (Mikail Samyth Habibillah & Sheva Ramadhan) hingga melaju sebagai Finalis Nasional GEMASTIK XIX 2026 pada divisi Pengembangan Perangkat Lunak.',
      highlights: [
        'Graf jalan Kota Padang diprakomputasi terlebih dahulu agar perhitungan rute berjalan lokal di perangkat tanpa permintaan API eksternal.',
        'Memandu pengguna menuju shelter dan zona aman terdekat ketika konektivitas seluler terputus pasca-bencana.',
        'Diakui sebagai Finalis Nasional kategori Software Development pada GEMASTIK XIX 2026.',
      ],
    },
  },
  {
    slug: 'eva',
    circledIndex: '②',
    index: 'SYS://02_EVA_ASSISTANT',
    title: 'EVA',
    year: '2026',
    badge: 'In Active Development',
    featured: false,
    summary:
      'Asisten virtual desktop local-first berbasis suara dan teks dengan memori semantik lokal, hybrid model routing, dan latensi rendah.',
    tags: ['Rust', 'Tauri v2', 'sqlite-vec'],
    repoUrl: 'https://github.com/muhammadhabib16',
    caseStudy: {
      contextProblem:
        'Asisten AI berbasis cloud sering bergantung penuh pada konektivitas, memiliki isu privasi data personal, dan kurang terintegrasi dengan alur kerja desktop lokal.',
      approachArchitecture:
        'Dirancang dengan backend Rust & Tauri v2 untuk footprint ringan, Ollama untuk inferensi lokal, SQLite + sqlite-vec untuk penyimpanan memori vektor lokal, OpenRouter untuk fallback model kompleks, serta pipeline TTS bahasa Indonesia ekspresif.',
      roleLabel: 'Focus',
      roleAndFocus:
        'Arsitektur modular berbasis file konteks .md, proteksi rate-limit, dan optimasi berjalan stabil pada perangkat keras laptop konsumen.',
      highlights: [
        'Hybrid model routing: inferensi cepat melalui Ollama lokal dengan fallback OpenRouter untuk penalaran kompleks.',
        'Penyimpanan memori semantik jangka panjang sepenuhnya lokal menggunakan SQLite dan ekstensi sqlite-vec.',
        'Integrasi pipeline suara (TTS) bahasa Indonesia yang ekspresif di atas footprint desktop Tauri v2 yang ringan.',
      ],
    },
  },
  {
    slug: 'portal-proteksi-tanaman',
    circledIndex: '③',
    index: 'SYS://03_PORTAL_UNAND',
    title: 'Portal Departemen Proteksi Tanaman Unand',
    year: '2025–2026',
    badge: 'Production Deployment',
    featured: false,
    summary:
      'Portal web akademik resmi dengan manajemen konten headless, pencarian full-text berkecepatan tinggi, dan deployment terkontainerisasi.',
    tags: ['Next.js', 'Headless CMS', 'Full-Text Search'],
    caseStudy: {
      contextProblem:
        'Departemen membutuhkan platform publikasi akademik modern yang mudah dikelola staf non-teknis sekaligus cepat diakses mahasiswa dan publik.',
      approachArchitecture:
        'Antarmuka modern berbasis Next.js terhubung ke arsitektur Headless CMS dan basis data relasional, didukung mesin indeks pencarian full-text untuk akses arsip instan, serta dijalankan secara terkontainerisasi di balik reverse proxy.',
      roleLabel: 'Outcome',
      roleAndFocus:
        'Resmi beroperasi sebagai portal publikasi informasi akademik Departemen Proteksi Tanaman Universitas Andalas.',
      highlights: [
        'Arsitektur Headless CMS dan basis data relasional mempermudah staf non-teknis mengelola publikasi, berita, dan informasi akademik.',
        'Indeks pencarian full-text menghadirkan penelusuran instan di seluruh arsip konten portal.',
        'Layanan berjalan dalam arsitektur terkontainerisasi di balik reverse proxy untuk reliabilitas operasional.',
      ],
    },
  },
  {
    slug: 'facultyware',
    circledIndex: '④',
    index: 'SYS://04_FACULTYWARE',
    title: 'Facultyware',
    year: '2026',
    badge: 'Team Web System',
    featured: false,
    summary:
      'Sistem manajemen lembur internal berbasis web dengan interaksi antarmuka parsial yang ringan tanpa overhead SPA berat.',
    tags: ['Express.js', 'HTMX', 'EJS'],
    caseStudy: {
      contextProblem:
        'Pencatatan dan persetujuan lembur staf secara manual rawan duplikasi dan lambat direkap.',
      approachArchitecture:
        'Dibangun bersama tim 5 orang memanfaatkan server-rendered EJS yang diperkaya HTMX untuk pembaruan fragmen DOM secara dinamis namun tetap sederhana dan mudah dipelihara.',
      roleLabel: 'Outcome',
      roleAndFocus:
        'Menyederhanakan alur pengajuan, persetujuan, dan rekapitulasi lembur secara terpusat.',
      highlights: [
        'Interaksi parsial berbasis HTMX memperbarui tabel dan status persetujuan tanpa memuat ulang seluruh halaman.',
        'Pendekatan Express.js + EJS menjaga basis kode tetap ringkas, cepat di-render, dan mudah dirawat jangka panjang.',
        'Mengurangi risiko duplikasi data dan mempercepat rekapitulasi lembur staf internal.',
      ],
    },
  },
];

export const experiences: readonly ExperienceItem[] = [
  {
    period: '2026 — PRESENT',
    role: 'Laboratory Teaching Assistant',
    organization: 'Laboratory of Systems Development (LSD), Universitas Andalas',
    impact:
      'Menyusun modul dan mengajar praktikum Dasar-Dasar Pemrograman serta Struktur Data dan Algoritma, sekaligus merawat sistem web dan backend internal laboratorium.',
  },
  {
    period: '2025 — 2026',
    role: 'Mobile Programming Mentor & Secretariat',
    organization: 'UKM Neo Telemetri, Universitas Andalas',
    impact:
      'Membimbing bootcamp pengembangan aplikasi Android (Kotlin & Flutter) serta mengelola operasional kesekretariatan organisasi IT kampus.',
  },
  {
    period: '2026',
    role: 'Workshop Instructor & Capstone Mentor',
    organization: 'Metro Institute',
    impact:
      'Mengajar workshop Java dan HTML/CSS serta menyusun panduan teknis dan rubrik penilaian proyek capstone e-commerce untuk peserta cohort.',
  },
];

// TODO: Verifikasi atau perbarui detail kontak di bawah jika berubah.
export const contactLinks: ContactLinks = {
  domain: 'https://habibdev.site',
  domainLabel: 'habibdev.site',
  github: 'https://github.com/muhammadhabib16',
  githubHandle: 'github.com/muhammadhabib16',
  email: 'mhabibmhabib05@gmail.com',
  linkedin: 'https://www.linkedin.com/in/muhammadhabib16',
  linkedinLabel: 'linkedin.com/in/muhammadhabib16',
};

export const techStackCategories: readonly TechStackCategory[] = [
  {
    id: 'languages',
    tabCode: '01',
    shortLabel: 'Languages',
    title: 'Core Languages',
    jpLabel: '言語',
    sheetTheme: 'folder-theme-deep',
    focus: 'Type-safe systems programming, web architecture, dan fondasi algoritma.',
    items: [
      { name: 'TypeScript', role: 'Strict frontend & Node.js tooling' },
      { name: 'Rust', role: 'Local-first desktop backend (EVA)' },
      { name: 'Kotlin', role: 'Offline-first Android & mentoring' },
      { name: 'Java', role: 'Teaching assistant & workshop OOP' },
      { name: 'SQL', role: 'Relational & vector data modeling' },
    ],
  },
  {
    id: 'infra',
    tabCode: '02',
    shortLabel: 'Infra & Data',
    title: 'Deployment & Data Layer',
    jpLabel: '基盤',
    sheetTheme: 'folder-theme-white',
    focus: 'Containerization, reverse proxy, dan penyimpanan reliabel untuk deployment nyata.',
    items: [
      { name: 'Docker', role: 'Multi-service app containers' },
      { name: 'Nginx', role: 'Reverse proxy & static routing' },
      { name: 'Linux', role: 'Server ops & dev environments' },
      { name: 'Git', role: 'Team collaboration & versioning' },
      { name: 'MySQL', role: 'Production CMS relational store' },
      { name: 'SQLite', role: 'Embedded offline & desktop DB' },
    ],
  },
  {
    id: 'mobile-ai',
    tabCode: '03',
    shortLabel: 'Mobile & AI',
    title: 'Offline-First & Local AI',
    jpLabel: '応用',
    sheetTheme: 'folder-theme-cyan',
    focus: 'Sistem tangguh tanpa ketergantungan cloud penuh dan latensi rendah di perangkat.',
    items: [
      { name: 'Android', role: 'Evacuation routing mobile app' },
      { name: 'Flutter', role: 'Bootcamp mobile mentoring stack' },
      { name: 'Tauri v2', role: 'Lightweight desktop AI shell' },
      { name: 'Ollama', role: 'Local LLM inference runtime' },
      { name: 'sqlite-vec', role: 'On-device semantic vector memory' },
      { name: 'OSMnx / NetworkX', role: 'Precomputed road-graph pipeline' },
    ],
  },
  {
    id: 'fullstack',
    tabCode: '04',
    shortLabel: 'Full-Stack',
    title: 'Web & Content Systems',
    jpLabel: 'ウェブ',
    sheetTheme: 'folder-theme-indigo',
    focus: 'Dari portal akademik headless CMS hingga aplikasi web server-rendered cepat.',
    items: [
      { name: 'Next.js', role: 'Production academic web portal' },
      { name: 'Astro', role: 'Fast static & creative web sites' },
      { name: 'Express.js', role: 'REST APIs & backend web services' },
      { name: 'HTMX', role: 'Lightweight partial DOM updates' },
      { name: 'Strapi', role: 'Headless CMS content workflows' },
      { name: 'Meilisearch', role: 'Instant full-text search engine' },
    ],
  },
];

export const honorHighlights: readonly HonorHighlight[] = [
  {
    index: '01',
    year: '2026',
    jpTag: '全国決勝',
    title: 'Finalis Nasional GEMASTIK XIX',
    context: 'Divisi Pengembangan Perangkat Lunak bersama tim AkuSukaProject (SiagaPadang).',
    accentClass: 'bg-[#2b2da8] text-white',
  },
  {
    index: '02',
    year: '2026',
    jpTag: '研究室',
    title: 'Asisten Lab LSD Unand',
    context: 'Menyusun modul & mengajar praktikum Dasar Pemrograman serta Struktur Data & Algoritma.',
    accentClass: 'bg-[#22c55e] text-[#062814]',
  },
  {
    index: '03',
    year: '2025–2026',
    jpTag: '指導',
    title: 'Mentor Mobile UKM Neo Telemetri',
    context: 'Membimbing bootcamp Android (Kotlin & Flutter) dan kesekretariatan organisasi IT.',
    accentClass: 'bg-[#28c4ff] text-[#0c1033]',
  },
  {
    index: '04',
    year: '2026',
    jpTag: '講師',
    title: 'Instruktur Metro Institute',
    context: 'Mengajar workshop Java & HTML/CSS serta merancang rubrik capstone e-commerce.',
    accentClass: 'bg-[#facc15] text-[#0c1033]',
  },
];

export const educationAndNow: EducationAndNow = {
  education: {
    degree: 'S1 Sistem Informasi',
    institution: 'Universitas Andalas',
    location: 'Padang, Indonesia',
    focus: 'Rekayasa Perangkat Lunak, Sistem Informasi Enterprise, dan Sistem Terapan.',
  },
  nowBuilding: [
    'Merancang memori semantik lokal & hybrid LLM routing pada EVA (Rust + Tauri v2 + sqlite-vec).',
    'Mengembangkan sistem & modul praktikum di Laboratory of Systems Development (LSD) Unand.',
    'Terbuka untuk kolaborasi proyek perangkat lunak & kesempatan magang SWE 2026.',
  ],
};

export const engineeringNotes: readonly EngineeringNote[] = [
  {
    slug: 'offline-evacuation-graph-padang',
    index: '01',
    code: 'NOTE://01_GRAPH',
    date: '2026-08',
    readTime: '5 min read',
    jpTag: '経路探索',
    category: 'Offline-First · Routing',
    tabClass: 'folder-tab-indigo',
    title: 'Merancang Graf Jalan Evakuasi Offline-First untuk Kota Padang',
    excerpt:
      'Bagaimana pipeline OSMnx/NetworkX memprakomputasi jaringan jalan pesisir menjadi bobot lokal ringan yang dapat dihitung tanpa internet di Android.',
    tags: ['Android', 'OSMnx', 'Dijkstra / A*'],
    sections: [
      {
        heading: 'Mengapa Routing Daring Gagal Saat Bencana',
        body: [
          'Pada menit-menit awal pasca-gempa besar di kawasan pesisir, BTS seluler berisiko padat atau terputus akibat gangguan listrik. Aplikasi peta yang mengandalkan request API routing daring justru menjadi tidak responsif saat paling dibutuhkan.',
          'Karena itu, pada SiagaPadang seluruh kalkulasi rute dipindahkan ke perangkat pengguna (edge-local). Server hanya berperan saat tahap build dataset, bukan saat pengguna membutuhkan jalur penyelamatan.',
        ],
      },
      {
        heading: 'Pipeline Prakomputasi Graf Jalan',
        body: [
          'Jaringan jalan Kota Padang diekstrak dari data OpenStreetMap menggunakan OSMnx dan dibersihkan dengan NetworkX untuk memangkas simpul buntu yang tidak relevan bagi navigasi pejalan kaki maupun kendaraan darurat.',
          'Setiap segmen menyimpan jarak serta penalti risiko dasar (seperti jarak dari garis pantai atau kapasitas jalur) sehingga algoritma pencarian rute terpendek dapat memilih shelter aman terdekat dalam hitungan milidetik di perangkat mobile.',
        ],
      },
      {
        heading: 'Pelajaran Kompresi & Keandalan',
        body: [
          'Memisahkan geometri visual jalan dari struktur adjacency list pencarian membuat pemuatan memori awal jauh lebih ringan. Pengguna tetap mendapat respons instan bahkan pada ponsel Android kelas menengah.',
        ],
      },
    ],
    takeaways: [
      'Pindahkan tahap mahal (cleaning topologi & indexing simpul) ke pipeline offline saat build-time.',
      'Pisahkan graf kalkulasi rute dari layer polyline visual agar alokasi RAM mobile tetap kecil.',
      'Rancang fallback lokasi manual jika GPS cold-start terhambat bangunan tinggi.',
    ],
  },
  {
    slug: 'local-first-semantic-memory-tauri',
    index: '02',
    code: 'NOTE://02_MEMORY',
    date: '2026-09',
    readTime: '6 min read',
    jpTag: '記憶基盤',
    category: 'Local AI · Desktop',
    tabClass: 'folder-tab-cyan',
    title: 'Memori Semantik Lokal dengan Rust, Tauri v2, dan sqlite-vec',
    excerpt:
      'Menjaga latensi rendah dan privasi catatan personal pada asisten desktop EVA lewat penyimpanan vektor embedded tanpa database cloud.',
    tags: ['Rust', 'Tauri v2', 'sqlite-vec'],
    sections: [
      {
        heading: 'Alasan Menghindari Vector DB Terpisah',
        body: [
          'Banyak prototipe asisten AI mewajibkan pengguna menjalankan daemon Docker atau layanan vector cloud terpisah. Untuk aplikasi desktop personal seperti EVA, pendekatan itu menaikkan friksi instalasi dan membuka isu privasi data harian.',
          'Dengan menggabungkan SQLite dan ekstensi sqlite-vec langsung di dalam proses Rust Tauri v2, seluruh riwayat konteks, preferensi, dan embedding hidup di satu file lokal yang mudah dicadangkan.',
        ],
      },
      {
        heading: 'Hybrid Model Routing: Lokal Cepat, Cloud Saat Perlu',
        body: [
          'Tidak semua perintah membutuhkan model frontier besar. Permintaan sederhana—seperti pencarian konteks atau balasan singkat—diarahkan ke Ollama lokal. Ketika prompt menuntut penalaran multi-langkah yang berat, router melakukan fallback terkontrol ke OpenRouter.',
          'Pola ini menjaga pengalaman suara tetap responsif di laptop konsumen sekaligus menghemat biaya token API.',
        ],
      },
      {
        heading: 'Konteks Berbasis File Markdown (.md)',
        body: [
          'Instruksi inti dan memori deklaratif disimpan dalam format .md yang mudah diaudit manusia. Pengguna selalu dapat membaca, menyunting, atau menghapus fakta yang diingat oleh asisten tanpa terjebak format biner tertutup.',
        ],
      },
    ],
    takeaways: [
      'Satu file SQLite + sqlite-vec jauh lebih pragmatis untuk aplikasi desktop single-user dibanding server terpisah.',
      'Hybrid routing antara Ollama lokal dan fallback cloud menyeimbangkan latensi, privasi, dan kualitas jawaban.',
      'File konteks .md membuat perilaku asisten transparan dan mudah di-debug.',
    ],
  },
  {
    slug: 'pragmatic-htmx-vs-spa',
    index: '03',
    code: 'NOTE://03_WEB',
    date: '2026-07',
    readTime: '4 min read',
    jpTag: '設計判断',
    category: 'Web Architecture',
    tabClass: 'folder-tab-yellow',
    title: 'Memilih HTMX + SSR dibanding SPA Berat untuk Sistem Internal',
    excerpt:
      'Studi kasus dari pengembangan Facultyware: kapan arsitektur server-rendered dengan fragmen parsial jauh lebih cepat dikirim dan mudah dirawat.',
    tags: ['Express.js', 'HTMX', 'EJS'],
    sections: [
      {
        heading: 'Biaya Tersembunyi dari Over-Engineering Frontend',
        body: [
          'Pada aplikasi internal seperti manajemen lembur staf, sebagian besar alur kerja berupa tabel, filter tanggal, form pengajuan, dan tombol persetujuan. Memasang SPA dengan state store kompleks sering kali menggandakan logika validasi di client dan server.',
          'Pada Facultyware yang dikerjakan tim 5 orang, target utama adalah waktu pengembangan yang singkat, kode yang mudah dibaca anggota baru, dan minim bug sinkronisasi state.',
        ],
      },
      {
        heading: 'Interaksi Halus Tanpa Reload Penuh',
        body: [
          'Dengan Express.js + EJS di server dan atribut HTMX di markup HTML, aksi filter maupun persetujuan hanya mengembalikan potongan HTML yang berubah (partial DOM swap). Pengguna merasakan respons cepat ala aplikasi modern tanpa beban bundle JavaScript besar.',
        ],
      },
      {
        heading: 'Kapan Tetap Memilih Next.js atau Astro',
        body: [
          'HTMX bukan solusi tunggal untuk semua kasus. Untuk portal publik akademik dengan kebutuhan headless CMS dan pencarian instan seperti Portal Proteksi Tanaman Unand, pendekatan Next.js yang dipadukan dengan Headless CMS dan indeks pencarian full-text tetap lebih cocok. Untuk portofolio statis bervisual kaya, Astro adalah pilihan ideal.',
        ],
      },
    ],
    takeaways: [
      'Pilih kompleksitas frontend sesuai kebutuhan interaksi nyata, bukan tren default.',
      'Server-rendered HTML + HTMX menyatukan validasi dan rendering di satu sumber kebenaran.',
      'Pisahkan alat berdasarkan domain: SSR+HTMX untuk CRUD internal, Next.js untuk portal CMS, Astro untuk web konten cepat.',
    ],
  },
];

export function getProjectBySlug(slug: string): ProjectItem | undefined {
  return projects.find((project) => project.slug === slug);
}

export function getNoteBySlug(slug: string): EngineeringNote | undefined {
  return engineeringNotes.find((note) => note.slug === slug);
}
