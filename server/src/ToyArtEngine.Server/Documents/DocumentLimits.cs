namespace ToyArtEngine.Server.Documents;

/// <summary>
/// Hard limits for a Data Document read from a request (M04 §3.3 D16, M06 §10.4). The defaults
/// mirror <c>DEFAULT_DOCUMENT_LIMITS</c> in <c>@toyart/assets</c>, so the server accepts exactly the
/// documents a client can load.
/// </summary>
/// <param name="MaxBytes">UTF-8 bytes of the JSON text, checked before parsing. Default 8 MiB.</param>
/// <param name="MaxDepth">Nesting depth of objects and arrays (the root object is depth 1). Default 64.</param>
/// <param name="MaxEntitiesPerDocument">Items of the root object's <c>entities</c> array. Default 20,000.</param>
/// <param name="MaxStringLength">UTF-16 length of any string or key. Default 65,536.</param>
/// <param name="MaxKeysPerObject">Keys of one object and items of one array. Default 10,000.</param>
internal sealed record DocumentLimits(
    long MaxBytes,
    int MaxDepth,
    int MaxEntitiesPerDocument,
    int MaxStringLength,
    int MaxKeysPerObject)
{
    /// <summary>The defaults of <c>DEFAULT_DOCUMENT_LIMITS</c>.</summary>
    public static DocumentLimits Default { get; } = new(
        MaxBytes: 8L * 1024 * 1024,
        MaxDepth: 64,
        MaxEntitiesPerDocument: 20_000,
        MaxStringLength: 65_536,
        MaxKeysPerObject: 10_000);
}
