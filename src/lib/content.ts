import { getCollection, type CollectionEntry } from 'astro:content';
import siteData from '../content/data/site.json';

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

export interface ProjectItem {
  slug: string;
  circledIndex: string;
  index: string;
  title: string;
  year: string;
  badge: string;
  featured: boolean;
  summary: string;
  tags: readonly string[];
  previewImage?: string;
  repoUrl?: string;
  liveUrl?: string;
  caseStudy: ProjectCaseStudy;
}

export interface ProjectEntryItem extends ProjectItem {
  entry: CollectionEntry<'work'>;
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

export interface EngineeringNoteItem {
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
  takeaways: readonly string[];
}

export interface NoteEntryItem extends EngineeringNoteItem {
  entry: CollectionEntry<'notes'>;
}

export const profileIdentity: ProfileIdentity = siteData.profileIdentity;
export const contactLinks: ContactLinks = siteData.contactLinks;
export const educationAndNow: EducationAndNow = siteData.educationAndNow;

function normalizeSlug(id: string): string {
  return id.replace(/\.mdx?$/, '');
}

export async function getAllProjects(): Promise<ProjectEntryItem[]> {
  const entries = await getCollection('work');
  return entries
    .sort((a, b) => a.data.order - b.data.order)
    .map((entry) => ({
      slug: normalizeSlug(entry.id),
      circledIndex: entry.data.circledIndex,
      index: entry.data.index,
      title: entry.data.title,
      year: entry.data.year,
      badge: entry.data.badge,
      featured: entry.data.featured,
      summary: entry.data.summary,
      tags: entry.data.tags,
      previewImage: entry.data.previewImage,
      repoUrl: entry.data.repoUrl,
      liveUrl: entry.data.liveUrl,
      caseStudy: {
        contextProblem: entry.data.contextProblem,
        approachArchitecture: entry.data.approachArchitecture,
        roleLabel: entry.data.roleLabel,
        roleAndFocus: entry.data.roleAndFocus,
        highlights: entry.data.highlights,
      },
      entry,
    }));
}

export async function getAllNotes(): Promise<NoteEntryItem[]> {
  const entries = await getCollection('notes');
  return entries
    .sort((a, b) => a.data.order - b.data.order)
    .map((entry) => ({
      slug: normalizeSlug(entry.id),
      index: entry.data.index,
      code: entry.data.code,
      date: entry.data.date,
      readTime: entry.data.readTime,
      jpTag: entry.data.jpTag,
      category: entry.data.category,
      tabClass: entry.data.tabClass,
      title: entry.data.title,
      excerpt: entry.data.excerpt,
      tags: entry.data.tags,
      takeaways: entry.data.takeaways,
      entry,
    }));
}

export async function getAllExperiences(): Promise<ExperienceItem[]> {
  const entries = await getCollection('experiences');
  return entries
    .sort((a, b) => a.data.order - b.data.order)
    .map(({ data }) => ({
      period: data.period,
      role: data.role,
      organization: data.organization,
      impact: data.impact,
    }));
}

export async function getAllTechStack(): Promise<TechStackCategory[]> {
  const entries = await getCollection('techStack');
  return entries
    .sort((a, b) => a.data.order - b.data.order)
    .map(({ data }) => ({
      id: data.id,
      tabCode: data.tabCode,
      shortLabel: data.shortLabel,
      title: data.title,
      jpLabel: data.jpLabel,
      sheetTheme: data.sheetTheme,
      focus: data.focus,
      items: data.items,
    }));
}

export async function getAllHonors(): Promise<HonorHighlight[]> {
  const entries = await getCollection('honors');
  return entries
    .sort((a, b) => a.data.order - b.data.order)
    .map(({ data }) => ({
      index: data.index,
      year: data.year,
      jpTag: data.jpTag,
      title: data.title,
      context: data.context,
      accentClass: data.accentClass,
    }));
}
