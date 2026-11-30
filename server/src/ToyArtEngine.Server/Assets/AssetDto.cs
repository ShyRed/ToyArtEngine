using System.Text.Json.Serialization;

namespace ToyArtEngine.Server.Assets;

/// <summary>An uploaded Asset in HTTP answers (§11.1).</summary>
/// <param name="Id">The Asset ID, e.g. <c>texture.wood-crate</c>.</param>
/// <param name="Kind">"texture" or "mesh".</param>
/// <param name="MediaType">The stored media type, e.g. <c>image/png</c>.</param>
/// <param name="FileName">The lower-case file name.</param>
/// <param name="Sha256">Hex SHA-256 of the bytes.</param>
/// <param name="Size">Size in bytes.</param>
/// <param name="Width">Image width in pixels (textures only).</param>
/// <param name="Height">Image height in pixels (textures only).</param>
/// <param name="CreatedAt">Upload time.</param>
internal sealed record AssetDto(
    string Id,
    string Kind,
    string MediaType,
    string FileName,
    string Sha256,
    long Size,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Width,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Height,
    DateTimeOffset CreatedAt);

/// <summary>Answer of <c>GET /api/projects/{projectId}/assets</c>, sorted by id.</summary>
/// <param name="Assets">The Assets.</param>
internal sealed record AssetListResponse(IReadOnlyList<AssetDto> Assets);
