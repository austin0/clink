#!/usr/bin/env bash
# Apply clink's GitHub security settings to a repository you own.
# Run once after the repository is public (several of these are public-only on free plans):
#   scripts/harden-github.sh <owner>/<repo>
set -euo pipefail
R="${1:?usage: scripts/harden-github.sh <owner>/<repo>}"

echo "• Repository: squash merges only, delete merged branches, no wiki/projects"
gh api -X PATCH "repos/$R" -F has_wiki=false -F has_projects=false -F delete_branch_on_merge=true \
  -F allow_merge_commit=false -F allow_rebase_merge=false -F allow_squash_merge=true >/dev/null

echo "• Actions: read-only token, cannot approve pull requests"
gh api -X PUT "repos/$R/actions/permissions/workflow" -f default_workflow_permissions=read \
  -F can_approve_pull_request_reviews=false

echo "• Actions: outside contributors' pull requests wait for approval before running"
gh api -X PUT "repos/$R/actions/permissions/fork-pr-contributor-approval" \
  -f approval_policy=all_external_contributors

echo "• Dependabot alerts and security updates"
gh api -X PUT "repos/$R/vulnerability-alerts"
gh api -X PUT "repos/$R/automated-security-fixes"

echo "• Secret scanning with push protection"
gh api -X PATCH "repos/$R" --input - >/dev/null <<'JSON'
{"security_and_analysis":{"secret_scanning":{"status":"enabled"},"secret_scanning_push_protection":{"status":"enabled"}}}
JSON

echo "• Private vulnerability reporting"
gh api -X PUT "repos/$R/private-vulnerability-reporting"

echo "• Ruleset: main needs a pull request with passing CI; no force-push, no deletion"
existing=$(gh api "repos/$R/rulesets" --jq '.[] | select(.name=="Protect main") | .id')
method=POST; path="repos/$R/rulesets"
if [ -n "$existing" ]; then method=PUT; path="repos/$R/rulesets/$existing"; fi
gh api -X "$method" "$path" --input - >/dev/null <<'JSON'
{
  "name": "Protect main",
  "target": "branch",
  "enforcement": "active",
  "conditions": { "ref_name": { "include": ["~DEFAULT_BRANCH"], "exclude": [] } },
  "bypass_actors": [],
  "rules": [
    { "type": "deletion" },
    { "type": "non_fast_forward" },
    { "type": "required_linear_history" },
    { "type": "pull_request", "parameters": {
        "required_approving_review_count": 0,
        "dismiss_stale_reviews_on_push": true,
        "require_code_owner_review": false,
        "require_last_push_approval": false,
        "required_review_thread_resolution": true,
        "allowed_merge_methods": ["squash"] } },
    { "type": "required_status_checks", "parameters": {
        "strict_required_status_checks_policy": true,
        "do_not_enforce_on_create": false,
        "required_status_checks": [
          { "context": "Worker and dashboard", "integration_id": 15368 },
          { "context": "Bridge (Python)", "integration_id": 15368 } ] } }
  ]
}
JSON

echo "Done."
