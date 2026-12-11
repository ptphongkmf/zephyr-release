/**
 * Per-member release data used in template contexts (e.g. `{{ releases }}`).
 * Each entry describes one workspace member (or the single root project/package/module in single-member mode).
 *
 * Populated during the member loop in review.prepare / review.publish / auto workflows.
 */
export interface ReleaseContextEntry {
  name: string;
  nextVersion: string;
  tagName: string;
  title: string;
  changelogRelease?: string;
  memberHeader?: string;
  memberBody?: string;
  memberFooter?: string;
  memberBlock?: string;
}
