# WorkflowMax API foundation

This server-only package contains OAuth URL, token exchange and refresh helpers
and a limited WorkflowMax by BlueRock v2 read client. It must not be used in a
browser. EnAIble supplies the tenant-bound OAuth flow, Google Secret Manager
storage and refresh coordination; this package does not do those things itself.

The read client supports list/get for clients, jobs, leads, quotes, invoices and
timesheets, and get for a client contact. The provider does not document a
general contact-list endpoint. Responses are untrusted `unknown` values and
must be validated by the consumer before use. The account ID and token must be
resolved from a verified server-side connection, never supplied by a browser
or model. The helpers do not retry failed operations.

EnAIble exposes owner/admin session reads and separately opted-in read-only
organisation MCP tools. See `apps/enaible/README.md` for setup, credential
retention, and limitations. The flow has not been verified with a live account.
Use separately approved, deterministic write actions; this package intentionally
exposes no mutations. Scoped unattended automation identities and CRUD approval
flows are not implemented. Full CRUD is not documented for all selected
resources in v2, including invoices and lead deletion.

References: [authentication](https://support.workflowmax.com/hc/en-us/articles/28754786654233-API-authentication),
[v2 API](https://api-docs.workflowmax.com/), and
[rate limits](https://api-docs.workflowmax.com/basic/rate-limiting.md).
