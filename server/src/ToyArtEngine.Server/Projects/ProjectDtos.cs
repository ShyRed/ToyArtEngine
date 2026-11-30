namespace ToyArtEngine.Server.Projects;

/// <summary>Answer of <c>GET /api/projects/{projectId}/documents</c> (§10.5), sorted by id.</summary>
/// <param name="Documents">The Project Documents.</param>
internal sealed record DocumentListResponse(IReadOnlyList<DocumentListItem> Documents);

/// <summary>One Project Document in a listing.</summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Type">The envelope "type".</param>
/// <param name="Revision">The opaque Revision token.</param>
/// <param name="Source">"files", "database" or "base".</param>
internal sealed record DocumentListItem(string Id, string Type, string Revision, string Source);

/// <summary>Answer of a document <c>PUT</c>: the id and its new Revision.</summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Revision">The new Revision token.</param>
internal sealed record SaveDocumentResponse(string Id, string Revision);

/// <summary>Answer of <c>GET …/documents/{assetId}/history</c>, newest first.</summary>
/// <param name="Source">"git" (files mode) or "database".</param>
/// <param name="Revisions">The stored Revisions.</param>
internal sealed record DocumentHistoryResponse(string Source, IReadOnlyList<DocumentHistoryItem> Revisions);

/// <summary>One Revision in a history.</summary>
/// <param name="Revision">The Revision token.</param>
/// <param name="AuthorId">The Account that saved it, or null.</param>
/// <param name="CreatedAt">When it was saved.</param>
/// <param name="ContentHash"><c>sha256-&lt;hex&gt;</c> of the canonical MessagePack.</param>
/// <param name="Deleted">True when this Revision deleted the document.</param>
internal sealed record DocumentHistoryItem(string Revision, string? AuthorId, DateTimeOffset CreatedAt, string ContentHash, bool Deleted);
