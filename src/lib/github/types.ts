// Minimal shapes of the GitHub REST responses we read. Fields we don't use are omitted.

export type AuthorAssociation =
  | "OWNER"
  | "MEMBER"
  | "COLLABORATOR"
  | "CONTRIBUTOR"
  | "FIRST_TIME_CONTRIBUTOR"
  | "FIRST_TIMER"
  | "MANNEQUIN"
  | "NONE";

export interface GhUser {
  login: string;
  id: number;
  avatar_url?: string;
  type?: string;
}

export interface GhLabel {
  name: string;
}

export interface GhIssue {
  number: number;
  title: string;
  body?: string | null;
  html_url: string;
  repository_url: string;
  state: "open" | "closed";
  state_reason?: string | null;
  user: GhUser | null;
  labels: (GhLabel | string)[];
  assignee?: GhUser | null;
  assignees?: GhUser[] | null;
  comments: number;
  created_at: string;
  updated_at: string;
  closed_at?: string | null;
  author_association?: AuthorAssociation;
  pull_request?: { url?: string; html_url?: string; merged_at?: string | null };
}

export interface GhSearchResult<T> {
  total_count: number;
  incomplete_results: boolean;
  items: T[];
}

export interface GhRepo {
  full_name: string;
  stargazers_count: number;
  archived: boolean;
  disabled?: boolean;
  default_branch: string;
  pushed_at: string | null;
  size: number;
  topics?: string[];
  language?: string | null;
  license?: { spdx_id?: string | null; key?: string } | null;
  private?: boolean;
}

export interface GhPull {
  number: number;
  html_url: string;
  title: string;
  state: "open" | "closed";
  user: GhUser | null;
  author_association: AuthorAssociation;
  created_at: string;
  closed_at: string | null;
  merged_at: string | null;
  body?: string | null;
}

export interface GhComment {
  id: number;
  user: GhUser | null;
  body?: string;
  created_at: string;
  author_association: AuthorAssociation;
}

export interface GhReview {
  id: number;
  user: GhUser | null;
  state: string;
  submitted_at?: string | null;
  author_association: AuthorAssociation;
  html_url?: string;
}

export interface GhCommunityProfile {
  health_percentage?: number;
  files: {
    contributing?: { url?: string; html_url?: string } | null;
    license?: { spdx_id?: string | null } | null;
    code_of_conduct?: { url?: string } | null;
    code_of_conduct_file?: { url?: string } | null;
  };
}

export interface GhTimelineEvent {
  event: string;
  created_at?: string;
  actor?: GhUser | null;
  user?: GhUser | null;
  body?: string;
  author_association?: AuthorAssociation;
  source?: {
    type?: string;
    issue?: {
      number: number;
      html_url: string;
      state: "open" | "closed";
      user?: GhUser | null;
      author_association?: AuthorAssociation;
      repository_url?: string;
      pull_request?: { url?: string; html_url?: string; merged_at?: string | null };
    };
  };
}

export interface GhTree {
  sha: string;
  truncated: boolean;
  tree: { path: string; type: "blob" | "tree" | "commit"; size?: number }[];
}

export interface GhCodeSearchItem {
  path: string;
  repository: { full_name: string };
}

export interface GhCommit {
  sha: string;
  commit: { author?: { date?: string } | null; committer?: { date?: string } | null; message: string };
  /** Only on GET /repos/{o}/{r}/commits/{sha}. */
  files?: { filename: string }[];
}
