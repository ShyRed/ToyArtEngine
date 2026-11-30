using System.Globalization;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;

namespace ToyArtEngine.Server.Assets;

/// <summary>An upload that passed every check: its format and, for images, its size.</summary>
/// <param name="Format">The sniffed format.</param>
/// <param name="Width">Image width in pixels (textures), else null.</param>
/// <param name="Height">Image height in pixels (textures), else null.</param>
internal sealed record ValidatedUpload(UploadFormatInfo Format, int? Width, int? Height);

/// <summary>The outcome of <see cref="UploadValidator.Validate"/>.</summary>
/// <param name="Upload">The validated upload; null when rejected.</param>
/// <param name="Error">The rejection (TAE8802, TAE8803 or TAE8804); null when valid.</param>
/// <param name="Problems">The listed problems of a TAE8804 rejection.</param>
internal sealed record UploadValidationResult(ValidatedUpload? Upload, ToyArtException? Error, IReadOnlyList<ToyArtProblemItem> Problems);

/// <summary>
/// Steps 2–4 of upload validation (§11.2, S5) over the received bytes: sniffing and the extension
/// check (TAE8802), image dimensions (TAE8803) and glTF structure (TAE8804). The size limit (step 1)
/// is enforced while receiving (<see cref="BlobStore.ReceiveAsync"/>); the file name rule
/// (<see cref="IsValidFileName"/>, TAE8814) is checked before reading the body.
/// </summary>
internal static partial class UploadValidator
{
    /// <summary>The upload file name rule: lower case, <c>^[a-z0-9][a-z0-9._-]{0,99}\.(png|jpg|jpeg|webp|ktx2|glb|gltf)$</c>.</summary>
    /// <param name="fileName">The <c>X-ToyArt-File-Name</c> value.</param>
    /// <returns>Whether it is allowed.</returns>
    public static bool IsValidFileName(string? fileName) => fileName is not null && FileNamePattern().IsMatch(fileName);

    /// <summary>Validates received upload bytes.</summary>
    /// <param name="content">The seekable upload (the temp file).</param>
    /// <param name="fileName">The validated file name (its extension must match the content).</param>
    /// <param name="maxImageDimension">The largest allowed image side (<c>Uploads:MaxImageDimension</c>).</param>
    /// <returns>The validated upload, or the rejection.</returns>
    public static UploadValidationResult Validate(Stream content, string fileName, int maxImageDimension)
    {
        ArgumentNullException.ThrowIfNull(content);
        ArgumentNullException.ThrowIfNull(fileName);
        var sniffed = FormatSniffer.Sniff(content);
        if (sniffed.Format is not { } format)
        {
            return Rejected(ServerErrors.UploadFormatRejected(sniffed.Detected, fileName));
        }

        var info = UploadFormatInfo.Of(format);
        if (!info.MatchesExtension(fileName))
        {
            return Rejected(ServerErrors.UploadFormatRejected(info.Name + ", which does not match the file extension", fileName));
        }

        if (info.Kind == UploadFormatInfo.Mesh)
        {
            var problems = format == UploadFormat.Glb ? GltfValidator.ValidateGlb(content) : GltfValidator.ValidateGltfJson(content);
            return problems.Count > 0
                ? new UploadValidationResult(null, ServerErrors.InvalidGltf(), problems)
                : new UploadValidationResult(new ValidatedUpload(info, null, null), null, []);
        }

        if (ImageHeaders.Read(format, content) is not { } size)
        {
            return Rejected(ServerErrors.ImageDimensionsRejected("the image header cannot be read", maxImageDimension));
        }

        if (size.Width < 1 || size.Height < 1 || size.Width > maxImageDimension || size.Height > maxImageDimension)
        {
            var reason = string.Create(CultureInfo.InvariantCulture, $"{size.Width} x {size.Height} px is outside 1 to {maxImageDimension} px per side");
            return Rejected(ServerErrors.ImageDimensionsRejected(reason, maxImageDimension));
        }

        return new UploadValidationResult(new ValidatedUpload(info, (int)size.Width, (int)size.Height), null, []);
    }

    private static UploadValidationResult Rejected(ToyArtException error) => new(null, error, []);

    [GeneratedRegex("^[a-z0-9][a-z0-9._-]{0,99}\\.(png|jpg|jpeg|webp|ktx2|glb|gltf)$")]
    private static partial Regex FileNamePattern();
}
