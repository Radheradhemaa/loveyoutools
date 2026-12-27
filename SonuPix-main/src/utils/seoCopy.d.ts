export interface ToolSeoStep {
  title: string;
  text: string;
}

export interface ToolSeoFaq {
  q: string;
  a: string;
}

export interface ToolSeoProfile {
  title: string;
  description: string;
  keywords: string;
  noun: string;
  aboutParagraphs: string[];
  useCases: string[];
  steps: ToolSeoStep[];
  faqs: ToolSeoFaq[];
}

export function getToolSeoProfile(
  tool: { id: string; c: string; n: string; d: string },
  categoryName?: string
): ToolSeoProfile;
