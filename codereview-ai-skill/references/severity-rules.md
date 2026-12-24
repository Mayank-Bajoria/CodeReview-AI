# Severity & Risk Rules

CodeReview AI classifies each finding by **severity** and **category**, and summarizes each completed review with a **qualityScore** (`0`–`100`) and **riskLevel**.

## Finding Severities

- **`CRITICAL`**: Severe security vulnerability, credential exposure, or critical correctness failure that should block merge until resolved.
- **`HIGH`**: High-impact bug, security risk, or reliability defect likely to cause failures or unsafe behavior.
- **`MEDIUM`**: Moderate code-quality, maintainability, or potential bug issue (for example, unused variables or risky patterns).
- **`LOW`**: Minor style, readability, or low-risk improvement suggestion.
- **`INFO`**: Informational note with minimal operational risk.

## Review Risk Levels

- **`LOW`**: Clean or minor-only findings (for example, `qualityScore` near `100` with `0` or low-impact issues).
- **`MEDIUM`**: Moderate findings present that warrant developer attention before merging.
- **`HIGH`**: Significant bugs, security concerns, or high-severity findings detected.
- **`CRITICAL`**: Severe issues detected; requires immediate remediation before merge.

## Guidance for Agents

- Do not invent or upgrade/downgrade severities returned by the backend.
- Highlight `CRITICAL` and `HIGH` findings first when summarizing results to the user.
- If `issuesFound === 0` and `qualityScore === 100`, state clearly that no issues were found and do not fabricate findings.
