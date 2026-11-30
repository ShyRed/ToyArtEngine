using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>Project Document and Asset errors (TAE88xx, M06 contract §10, §11 and §15).</summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8801: the upload is too large.</summary>
    public static ToyArtException UploadTooLarge(long maxBytes) => new(
        ToyArtErrorCodes.UploadTooLarge,
        "Upload too large",
        string.Create(CultureInfo.InvariantCulture, $"The upload exceeds {maxBytes} bytes."),
        "Uploads are limited by ToyArt:Uploads:MaxBytes.",
        "Make the file smaller (compress textures to KTX2, simplify meshes) or raise the limit.");

    /// <summary>TAE8802: not an allowed format, or the extension does not match the content.</summary>
    public static ToyArtException UploadFormatRejected(string detected, string fileName) => new(
        ToyArtErrorCodes.UploadFormatRejected,
        "Upload format rejected",
        $"\"{fileName}\" was detected as {detected}.",
        "Only PNG, JPEG, WebP, KTX2, GLB and glTF are accepted, and the extension must match the content.",
        "Export the file in an allowed format with the matching extension.");

    /// <summary>TAE8803: image dimensions outside the limit, or an unreadable header.</summary>
    public static ToyArtException ImageDimensionsRejected(string reason, int maxDimension) => new(
        ToyArtErrorCodes.ImageDimensionsRejected,
        "Image dimensions rejected",
        $"The image was rejected: {reason}.",
        string.Create(CultureInfo.InvariantCulture, $"Image sides must be 1 to {maxDimension} px (ToyArt:Uploads:MaxImageDimension) with a readable header."),
        "Resize the image or re-export it.");

    /// <summary>TAE8804: invalid glTF structure (problems listed separately).</summary>
    public static ToyArtException InvalidGltf() => new(
        ToyArtErrorCodes.InvalidGltf,
        "Invalid glTF",
        "The glTF structure is invalid.",
        "Uploaded meshes must be self-contained glTF 2.0 with consistent lengths, chunks and views.",
        "Fix every listed problem; embed buffers and images instead of referencing files.");

    /// <summary>TAE8805: the document changed since the given Revision.</summary>
    public static ToyArtException RevisionConflict(string assetId) => new(
        ToyArtErrorCodes.RevisionConflict,
        "Revision conflict",
        $"The document \"{assetId}\" changed since the given Revision.",
        "Writes name the Revision they are based on, so concurrent edits never overwrite each other silently.",
        "Reload the document (currentRevision is listed), merge your change and save again.");

    /// <summary>TAE8806: envelope, id or normalization problems (problems listed separately).</summary>
    public static ToyArtException InvalidDocument(string assetId) => new(
        ToyArtErrorCodes.InvalidDocument,
        "Invalid document",
        $"The body for \"{assetId}\" is not a valid Data Document.",
        "The server stores only documents with a valid envelope that pass the normalization rules.",
        "Fix every listed problem.");

    /// <summary>TAE8807: no document with that Asset ID.</summary>
    public static ToyArtException DocumentNotFound(string assetId) => new(
        ToyArtErrorCodes.DocumentNotFound,
        "Document not found",
        $"No document has the Asset ID \"{assetId}\".",
        "The Project has no stored or shipped document with this id.",
        "Check the id, or create the document with If-None-Match: *.");

    /// <summary>TAE8808: the Asset ID breaks the rules or has a prefix this route does not store.</summary>
    public static ToyArtException InvalidAssetId(string assetId, string reason) => new(
        ToyArtErrorCodes.InvalidAssetId,
        "Invalid Asset ID",
        $"\"{assetId}\" {reason}.",
        "Asset IDs are a kind prefix plus a kebab name; documents use level., prefab., anim. or data., uploads texture. or mesh.",
        "Fix the id.");

    /// <summary>TAE8809: this server hosts another Project.</summary>
    public static ToyArtException UnknownProject(string projectId) => new(
        ToyArtErrorCodes.UnknownProject,
        "Unknown Project",
        $"This server does not host the Project \"{projectId}\".",
        "One server hosts one Project (ToyArt:Project:Id).",
        "Use the Project id the server is configured with.");

    /// <summary>TAE8810: two content files declare the same id.</summary>
    public static ToyArtException DuplicateDocumentId(string assetId, string firstPath, string secondPath) => new(
        ToyArtErrorCodes.DuplicateDocumentId,
        "Duplicate document id",
        $"\"{firstPath}\" and \"{secondPath}\" both declare the id \"{assetId}\".",
        "Every document id must be unique in the content folder.",
        "Rename or delete one of the two files.");

    /// <summary>TAE8811: no Asset with that id.</summary>
    public static ToyArtException AssetNotFound(string assetId) => new(
        ToyArtErrorCodes.AssetNotFound,
        "Asset not found",
        $"No Asset has the id \"{assetId}\".",
        "The Project has no uploaded Asset with this id.",
        "Check the id.");

    /// <summary>TAE8812: an Asset or upload file of that id or name exists.</summary>
    public static ToyArtException AssetExists(string assetIdOrFileName) => new(
        ToyArtErrorCodes.AssetExists,
        "Asset exists",
        $"An Asset or upload file \"{assetIdOrFileName}\" already exists.",
        "Uploads never replace an existing Asset silently.",
        "Delete the existing Asset first, or upload under another name.");

    /// <summary>TAE8813: a document write without a precondition header.</summary>
    public static ToyArtException PreconditionRequired() => new(
        ToyArtErrorCodes.PreconditionRequired,
        "Precondition required",
        "The write has neither If-Match nor If-None-Match.",
        "Document writes must name the Revision they replace, or declare that the document must not exist yet.",
        "Send If-Match: \"<revision>\" to update or delete, or If-None-Match: * to create.");

    /// <summary>TAE8814: missing or invalid upload file name.</summary>
    public static ToyArtException InvalidFileName(string? fileName) => new(
        ToyArtErrorCodes.InvalidFileName,
        "Invalid file name",
        fileName is null ? "The X-ToyArt-File-Name header is missing." : $"The file name \"{fileName}\" is not allowed.",
        "File names are lower case, ^[a-z0-9][a-z0-9._-]{0,99}, with a .png, .jpg, .jpeg, .webp, .ktx2, .glb or .gltf extension.",
        "Rename the file, e.g. wood-crate.png.");
}
