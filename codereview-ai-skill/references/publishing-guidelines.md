# Publishing Guidelines

Publishing review findings as GitHub inline comments is a **write action on an external repository** and is strictly gated by both agent workflow rules and backend enforcement.

## Required Two-Step Approval Flow

### 1. Prepare Approval (`prepare-publish`)
- **Endpoint:** `POST /api/agent/pull-requests/:id/reviews/:reviewId/prepare-publish`
- **Required Scope:** `publish`
- **Request Body:** `{ "findingIds": ["..."] }` (optional; if omitted, prepares all findings on the review)
- **Response (`201`):**
  - `approval.approvalId`: Unique server-generated approval ID
  - `approval.confirmationCode`: Short-lived confirmation code (format `CONFIRM-XXXXXXXX`)
  - `approval.expiresAt`: ISO timestamp (valid for **5 minutes**)
  - `approval.commitSha`: Exact reviewed commit SHA bound to this approval
  - `approval.findingIds`: Sorted list of finding IDs bound to this approval
  - `approval.findingCount`: Count of approved findings

### 2. Explicit Human Confirmation
Before calling `--publish`, you **must** show the user:
- Repository and PR number
- Exact `commitSha`
- The selected findings (IDs, file paths, lines, and titles)
- The `confirmationCode` and `expiresAt`

Wait for the user to explicitly confirm publishing in their next message.

### 3. Publish Comments (`publish`)
- **Endpoint:** `POST /api/agent/pull-requests/:id/reviews/:reviewId/publish`
- **Required Scope:** `publish`
- **Request Body:** `{ "approvalId": "...", "confirmationCode": "...", "findingIds": ["..."] }`
- **Response (`200`):**
  - `publish.githubReviewId`
  - `publish.githubReviewUrl`
  - `publish.commentsPublished`
  - `publish.findingsSkipped`

## Hard Safety Rules

1. **Never bypass `prepare-publish`:** The backend rejects any publish request missing a valid, unconsumed, unexpired approval matching the exact PR, review, commit SHA, and finding IDs.
2. **COMMENT-only reviews:** The backend always submits GitHub reviews with `event: "COMMENT"`. Never attempt to approve, request changes, close, or merge a PR.
3. **No duplicate publishing:** Once a review is published (`githubReviewId` is stored), subsequent publish attempts return `409`.
4. **No stale commits:** If the PR head SHA changed on GitHub since the review ran, publishing is rejected (`409`). Re-run the review before preparing a new approval.
5. **Diff anchoring:** Findings that do not map to valid changed lines in the PR diff are skipped by the backend (`findingsSkipped`); if zero findings can be anchored, no empty GitHub review is created (`422`).
