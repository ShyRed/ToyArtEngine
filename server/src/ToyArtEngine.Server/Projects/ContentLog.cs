using Microsoft.Extensions.Logging;

namespace ToyArtEngine.Server.Projects;

/// <summary>Source-generated log messages of Project content (documents and uploads), category <c>ToyArtEngine.Assets</c>.</summary>
internal static partial class ContentLog
{
    /// <summary>Two content files declare one id (TAE8810); both paths are content-relative.</summary>
    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Duplicate document id {AssetId}: {FirstPath} and {SecondPath}")]
    public static partial void DuplicateDocumentId(ILogger logger, string code, string assetId, string firstPath, string secondPath);

    /// <summary>An upload was rejected by validation.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "{Code} Upload {FileName} rejected")]
    public static partial void UploadRejected(ILogger logger, string code, string fileName);

    /// <summary>An upload was stored.</summary>
    [LoggerMessage(Level = LogLevel.Information, Message = "Stored upload {AssetId} ({Size} bytes) for {AccountId}")]
    public static partial void UploadStored(ILogger logger, string assetId, long size, string accountId);
}
