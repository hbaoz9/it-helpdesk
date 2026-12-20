# AI fallback configuration (D06)

Backend environment only; never expose keys in frontend configuration.

- `GEMINI_API_KEY`: required, existing key.
- `GEMINI_MODEL`: primary model, existing default unchanged.
- `GEMINI_FALLBACK_ENABLED=true`: explicit opt-in; otherwise no fallback.
- `GEMINI_FALLBACK_MODEL`: required when enabled; must differ from primary.

Leave fallback disabled unless both models are available to the same backend
account. To turn fallback off, remove the flag or set it to `false` and apply the
backend environment change. This does not change ticket submission.

The secondary uses the same Gemini account/key. There is no cross-vendor routing.
At most two SDK calls, with SDK retries disabled, share a hard 30-second deadline.
With fallback enabled the primary HTTP timeout is capped at 15 seconds; the
secondary receives only the remaining budget. Eligible failures: HTTP
408/500/502/503/504, explicit TimeoutError, or fetch transport failure. Cancellation,
429, key/configuration errors and malformed output never trigger fallback.

The existing in-process quota remains 10 requests per user per rolling hour;
a fallback does not consume another user request. Quota resets on process restart,
consistent with the approved single-instance deployment. No prompt logging.
The Requester chat warns before submission: descriptions go to Gemini; do not
include passwords, verification codes, or sensitive data. Backend validation
rejects known credential patterns, but it cannot detect all sensitive data.
Use **Hủy phân tích** or close the chat to cancel; minimizing keeps it running.
Client disconnect cancels the backend request. SDK cancellation does not guarantee
that the provider stops computation or billing. **Tạo yêu cầu** still submits
the manual form directly to the ticket API when AI is off or unavailable.
