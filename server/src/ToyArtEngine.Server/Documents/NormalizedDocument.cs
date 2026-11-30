namespace ToyArtEngine.Server.Documents;

/// <summary>
/// A Data Document after normalization (M04 §3.3): the one data model canonical JSON and canonical
/// MessagePack are written from. Values are <c>null</c>, <see cref="bool"/>, <see cref="double"/>
/// (finite; integral values are safe integers; never -0), <see cref="string"/> (well formed),
/// <see cref="List{T}"/> of values, or <see cref="Dictionary{TKey, TValue}"/> from key to value
/// (keys in no particular order; the writers sort them).
/// </summary>
internal sealed class NormalizedDocument
{
    /// <summary>Wraps a normalized root object.</summary>
    /// <param name="root">The root object; it must already follow the rules above.</param>
    public NormalizedDocument(Dictionary<string, object?> root)
    {
        ArgumentNullException.ThrowIfNull(root);
        Root = root;
    }

    /// <summary>The root object.</summary>
    public IReadOnlyDictionary<string, object?> Root { get; }

    /// <summary>The envelope <c>type</c>, or null when it is missing or not a string.</summary>
    public string? Type => Root.GetValueOrDefault("type") as string;

    /// <summary>The envelope <c>id</c>, or null when it is missing or not a string.</summary>
    public string? Id => Root.GetValueOrDefault("id") as string;

    /// <summary>The envelope <c>formatVersion</c> when it is an integer, else null.</summary>
    public long? FormatVersion =>
        Root.GetValueOrDefault("formatVersion") is double number && Math.Floor(number) == number ? (long)number : null;
}
