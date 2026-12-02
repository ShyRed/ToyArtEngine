using System.Security.Cryptography;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>A tagged, encoded Critical Data payload; <see cref="Data"/> is the decoded object it was made from.</summary>
public sealed class CriticalPayload
{
    private CriticalPayload(int dataTag, ReadOnlyMemory<byte> bytes, object data)
    {
        DataTag = dataTag;
        Bytes = bytes;
        Data = data;
        Hash = Convert.ToHexStringLower(SHA256.HashData(bytes.Span));
    }

    /// <summary>The Critical Data tag (built-in 200–299, Game ≥ 10000).</summary>
    public int DataTag { get; }

    /// <summary>The MessagePack bytes sent in <c>CriticalOutput.payload</c> and cached.</summary>
    public ReadOnlyMemory<byte> Bytes { get; }

    /// <summary>The decoded payload object (a generated Critical Data type).</summary>
    public object Data { get; }

    /// <summary>Lower-case hex SHA-256 of <see cref="Bytes"/> (the golden and input hash).</summary>
    public string Hash { get; }

    /// <summary>Encodes data with the formatter that engine or Game codegen registered for its tag (TAE8943 if none).</summary>
    /// <typeparam name="T">A generated Critical Data type.</typeparam>
    /// <param name="data">The payload object.</param>
    /// <returns>The payload.</returns>
    /// <exception cref="CriticalGenerationException">TAE8943: no formatter for <typeparamref name="T"/>.</exception>
    public static CriticalPayload From<T>(T data) where T : class
    {
        ArgumentNullException.ThrowIfNull(data);
        var format = CriticalDataFormats.ForType(typeof(T))
            ?? throw CriticalGenerationException.From(ServerErrors.CriticalDataTypeNotRegistered($"the type {typeof(T).FullName}"));
        return new CriticalPayload(format.Tag, format.Encode(data), data);
    }

    /// <summary>Decodes cached or received bytes of a tag (the cache and tests use this).</summary>
    /// <param name="dataTag">The tag.</param>
    /// <param name="bytes">The payload bytes.</param>
    /// <returns>The payload with its decoded <see cref="Data"/>.</returns>
    /// <exception cref="CriticalGenerationException">TAE8943: no formatter for the tag.</exception>
    public static CriticalPayload Decode(int dataTag, ReadOnlyMemory<byte> bytes)
    {
        var format = CriticalDataFormats.ForTag(dataTag)
            ?? throw CriticalGenerationException.From(ServerErrors.CriticalDataTypeNotRegistered(
                string.Create(System.Globalization.CultureInfo.InvariantCulture, $"the tag {dataTag}")));
        return new CriticalPayload(dataTag, bytes, format.Decode(bytes));
    }

    /// <summary>The typed data; TAE8943 when the tag is not <typeparamref name="T"/>'s.</summary>
    /// <typeparam name="T">The expected Critical Data type.</typeparam>
    /// <returns>The data.</returns>
    /// <exception cref="CriticalGenerationException">TAE8943: the payload is not a <typeparamref name="T"/>.</exception>
    public T As<T>() where T : class =>
        Data as T ?? throw CriticalGenerationException.From(ServerErrors.CriticalDataTypeNotRegistered(
            string.Create(System.Globalization.CultureInfo.InvariantCulture, $"tag {DataTag} as {typeof(T).FullName} (it holds {Data.GetType().FullName})")));
}
