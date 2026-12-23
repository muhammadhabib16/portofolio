export interface ProfileIdentity {
  nodeId: string;
  locationTag: string;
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

export const profileIdentity: ProfileIdentity = {
  nodeId: 'NODE://HABIBDEV',
  locationTag: 'LAYER_01 // PADANG, ID',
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
      roleLabel: 'Role & Team',
      roleAndFocus:
        'Dikembangkan bersama tim AkuSukaProject (Mikail Samyth Habibillah & Sheva Ramadhan) hingga melaju sebagai Finalis Nasional GEMASTIK XIX 2026.',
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
    tags: ['Next.js', 'Strapi', 'Docker'],
    caseStudy: {
      contextProblem:
        'Departemen membutuhkan platform publikasi akademik modern yang mudah dikelola staf non-teknis sekaligus cepat diakses mahasiswa dan publik.',
      approachArchitecture:
        'Frontend Next.js terhubung ke Strapi Headless CMS dan MySQL, diindeks menggunakan Meilisearch untuk pencarian instan, serta dijalankan di balik Nginx reverse proxy dalam container Docker.',
      roleLabel: 'Deployment & Stack',
      roleAndFocus:
        'Arsitektur full-stack headless CMS dan deployment produksi berbasis container agar pembaruan konten akademik serta pencarian publik tetap responsif.',
      highlights: [
        'Strapi Headless CMS + MySQL mempermudah staf non-teknis mengelola publikasi, berita, dan informasi akademik.',
        'Meilisearch menghadirkan indeks pencarian full-text instan di seluruh arsip konten portal.',
        'Layanan berjalan terkontainerisasi dengan Docker di balik Nginx reverse proxy untuk reliabilitas operasional.',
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
      roleLabel: 'Team Collaboration',
      roleAndFocus:
        'Kolaborasi tim 5 orang merancang alur pencatatan serta persetujuan lembur dengan arsitektur server-rendered yang efisien dan minim kompleksitas frontend.',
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
    period: '2026 — Present',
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

export function getProjectBySlug(slug: string): ProjectItem | undefined {
  return projects.find((project) => project.slug === slug);
}
