namespace ToyArtEngine.Server.Assets;

/// <summary>The upload formats M06 stores (§11): textures and meshes. Audio and MIDI wait for M14.</summary>
internal enum UploadFormat
{
    /// <summary>PNG image.</summary>
    Png,

    /// <summary>JPEG image.</summary>
    Jpeg,

    /// <summary>WebP image.</summary>
    WebP,

    /// <summary>KTX2 texture container.</summary>
    Ktx2,

    /// <summary>Binary glTF 2.0.</summary>
    Glb,

    /// <summary>Self-contained glTF 2.0 JSON.</summary>
    Gltf,
}

/// <summary>What the server knows about one upload format.</summary>
/// <param name="Format">The format.</param>
/// <param name="Name">Human name for messages, e.g. "a PNG image".</param>
/// <param name="Kind">"texture" or "mesh": the Asset ID prefix and the <c>assets.kind</c> value.</param>
/// <param name="MediaType">The stored and served media type.</param>
/// <param name="Extensions">File name extensions (lower case, without the dot) that may carry it.</param>
internal sealed record UploadFormatInfo(UploadFormat Format, string Name, string Kind, string MediaType, IReadOnlyList<string> Extensions)
{
    /// <summary>The "texture" kind.</summary>
    public const string Texture = "texture";

    /// <summary>The "mesh" kind.</summary>
    public const string Mesh = "mesh";

    private static readonly Dictionary<UploadFormat, UploadFormatInfo> All = new()
    {
        [UploadFormat.Png] = new(UploadFormat.Png, "a PNG image", Texture, "image/png", ["png"]),
        [UploadFormat.Jpeg] = new(UploadFormat.Jpeg, "a JPEG image", Texture, "image/jpeg", ["jpg", "jpeg"]),
        [UploadFormat.WebP] = new(UploadFormat.WebP, "a WebP image", Texture, "image/webp", ["webp"]),
        [UploadFormat.Ktx2] = new(UploadFormat.Ktx2, "a KTX2 texture", Texture, "image/ktx2", ["ktx2"]),
        [UploadFormat.Glb] = new(UploadFormat.Glb, "a binary glTF (GLB) mesh", Mesh, "model/gltf-binary", ["glb"]),
        [UploadFormat.Gltf] = new(UploadFormat.Gltf, "a glTF JSON mesh", Mesh, "model/gltf+json", ["gltf"]),
    };

    /// <summary>The information of a format.</summary>
    /// <param name="format">The format.</param>
    /// <returns>Its kind, media type and extensions.</returns>
    public static UploadFormatInfo Of(UploadFormat format) => All[format];

    /// <summary>True when <paramref name="fileName"/> ends with one of this format's extensions.</summary>
    /// <param name="fileName">A lower-case file name.</param>
    /// <returns>Whether the extension belongs to the format.</returns>
    public bool MatchesExtension(string fileName)
    {
        ArgumentNullException.ThrowIfNull(fileName);
        var dot = fileName.LastIndexOf('.');
        return dot >= 0 && Extensions.Contains(fileName[(dot + 1)..], StringComparer.Ordinal);
    }
}
