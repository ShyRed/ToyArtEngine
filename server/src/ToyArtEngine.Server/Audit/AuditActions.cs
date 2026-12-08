namespace ToyArtEngine.Server.Audit;

/// <summary>
/// The action names of the Audit Log (M17 contract §9.2, SEC-16). Names are API: scripts filter on
/// them (<c>GET /api/admin/audit?action=project.</c>), so they never change.
/// </summary>
internal static class AuditActions
{
    /// <summary><c>PUT /api/admin/accounts/{id}/roles</c>; target = account id; details <c>{ roles, previous }</c>.</summary>
    public const string AccountRolesSet = "account.roles.set";

    /// <summary>A sign-in of a username in <c>Auth:Admins</c> that gains <c>admin</c>; actor <c>system</c>; details <c>{ roles }</c>.</summary>
    public const string AccountRolesBootstrap = "account.roles.bootstrap";

    /// <summary><c>PUT /api/admin/projects/{p}/members/{a}</c>; target = account id; details <c>{ projectId, role }</c>.</summary>
    public const string ProjectMemberSet = "project.member.set";

    /// <summary><c>DELETE /api/admin/projects/{p}/members/{a}</c>; target = account id; details <c>{ projectId }</c>.</summary>
    public const string ProjectMemberRemove = "project.member.remove";

    /// <summary>A created or updated Project Document; target = asset id; details <c>{ projectId, revision, created }</c>.</summary>
    public const string ProjectDocumentSave = "project.document.save";

    /// <summary>A deleted Project Document; target = asset id; details <c>{ projectId, revision }</c>.</summary>
    public const string ProjectDocumentDelete = "project.document.delete";

    /// <summary>An uploaded Asset (201); target = asset id; details <c>{ projectId, sha256, size }</c>.</summary>
    public const string ProjectAssetUpload = "project.asset.upload";

    /// <summary>A deleted Asset; target = asset id; details <c>{ projectId }</c>.</summary>
    public const string ProjectAssetDelete = "project.asset.delete";

    /// <summary>A Project Archive export; target = project id; details <c>{ documents, blobs, bytes }</c>.</summary>
    public const string ProjectExport = "project.export";

    /// <summary>A successful Project Archive import; target = project id; details = the import result + <c>{ mode }</c>.</summary>
    public const string ProjectImport = "project.import";

    /// <summary>An admin kick; target = room id; details <c>{ playerId, accountId, reason }</c>.</summary>
    public const string RoomKick = "room.kick";

    /// <summary>An admin broadcast; target = room id or <c>''</c>; details <c>{ text, delivered }</c>.</summary>
    public const string Broadcast = "broadcast";

    /// <summary><c>POST /api/admin/gc</c> (a full collection, M18 §16.3); target <c>''</c>; details <c>{ gcHeapBytes }</c>.</summary>
    public const string ServerGc = "server.gc";

    /// <summary>A backup (admin route or scheduler, actor <c>system</c>); target = backup name; details <c>{ trigger, databaseBytes, blobsCopied }</c>.</summary>
    public const string BackupCreate = "backup.create";
}
