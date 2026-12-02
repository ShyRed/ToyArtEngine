using System.Buffers;
using System.Text.Json;
using MessagePack;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay;

/// <summary>Reads one payload value with a generated reader (M10 contract §4.4).</summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="reader">The reader, at the value.</param>
/// <returns>The value.</returns>
public delegate T PayloadReader<T>(ref MessagePackReader reader);

/// <summary>Writes one payload value with a generated writer.</summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="writer">The writer.</param>
/// <param name="value">The value.</param>
public delegate void PayloadWriter<T>(ref MessagePackWriter writer, T value);

/// <summary>Reads one data table row from JSON with a generated reader.</summary>
/// <typeparam name="T">The row type.</typeparam>
/// <param name="reader">The reader, at the row object's <c>StartObject</c>.</param>
/// <returns>The row.</returns>
public delegate T JsonRowReader<T>(ref Utf8JsonReader reader);

/// <summary>
/// The MessagePack codec of one payload struct: generated explicit read and write methods with the
/// schema's limits (no reflection, Native AOT safe). Failures throw <see cref="ProtocolMessageException"/>.
/// </summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="read">The generated reader.</param>
/// <param name="write">The generated writer.</param>
public sealed class PayloadCodec<T>(PayloadReader<T> read, PayloadWriter<T> write)
{
    /// <summary>The nesting limit <see cref="Decode"/> uses unless told otherwise (the server's message depth).</summary>
    public const int DefaultMaxDepth = 12;

    /// <summary>Reads one value.</summary>
    /// <param name="reader">The reader, at the value.</param>
    /// <returns>The value.</returns>
    public T Read(ref MessagePackReader reader) => read(ref reader);

    /// <summary>Writes one value after checking the schema's limits.</summary>
    /// <param name="writer">The writer.</param>
    /// <param name="value">The value.</param>
    public void Write(ref MessagePackWriter writer, T value) => write(ref writer, value);

    /// <summary>
    /// Decodes payload bytes: nesting within <paramref name="maxDepth"/>, no extension types, exactly
    /// one value, every schema limit (M10 §1 inv. 3).
    /// </summary>
    /// <param name="bytes">The payload bytes of an envelope.</param>
    /// <param name="maxDepth">The deepest nesting allowed.</param>
    /// <returns>The value.</returns>
    /// <exception cref="ProtocolMessageException">The bytes are malformed or break a limit.</exception>
    public T Decode(ReadOnlyMemory<byte> bytes, int maxDepth = DefaultMaxDepth) =>
        GamePayloadRuntime.Decode(bytes, maxDepth, read);

    /// <summary>The payload bytes of <paramref name="value"/>.</summary>
    /// <param name="value">The value.</param>
    /// <returns>The bytes.</returns>
    /// <exception cref="ProtocolMessageException">The value breaks a schema limit.</exception>
    public byte[] Encode(T value)
    {
        var buffer = new ArrayBufferWriter<byte>(64);
        var writer = new MessagePackWriter(buffer);
        write(ref writer, value);
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }
}

/// <summary>A Game Action: a request a client sends and a Rule Handler answers.</summary>
/// <typeparam name="TRequest">The request type.</typeparam>
/// <typeparam name="TResult">The result type.</typeparam>
/// <param name="tag">The tag (engine 1–9999, Game ≥ 10000).</param>
/// <param name="name">The action's name.</param>
/// <param name="request">The request codec.</param>
/// <param name="result">The result codec.</param>
public sealed class GameActionDescriptor<TRequest, TResult>(int tag, string name, PayloadCodec<TRequest> request, PayloadCodec<TResult> result)
{
    /// <summary>The tag.</summary>
    public int Tag { get; } = tag;

    /// <summary>The action's name.</summary>
    public string Name { get; } = name;

    /// <summary>The request codec.</summary>
    public PayloadCodec<TRequest> Request { get; } = request;

    /// <summary>The result codec.</summary>
    public PayloadCodec<TResult> Result { get; } = result;
}

/// <summary>A Game event: a server push to one or every member of a Room.</summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="tag">The tag.</param>
/// <param name="name">The event's name.</param>
/// <param name="payload">The payload codec.</param>
public sealed class GameEventDescriptor<T>(int tag, string name, PayloadCodec<T> payload)
{
    /// <summary>The tag.</summary>
    public int Tag { get; } = tag;

    /// <summary>The event's name.</summary>
    public string Name { get; } = name;

    /// <summary>The payload codec.</summary>
    public PayloadCodec<T> Payload { get; } = payload;
}

/// <summary>An Entity message: client → server → whoever owns the Entity (NET-26).</summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="tag">The tag.</param>
/// <param name="name">The message's name.</param>
/// <param name="payload">The payload codec.</param>
public sealed class EntityMessageDescriptor<T>(int tag, string name, PayloadCodec<T> payload)
{
    /// <summary>The tag.</summary>
    public int Tag { get; } = tag;

    /// <summary>The message's name.</summary>
    public string Name { get; } = name;

    /// <summary>The payload codec.</summary>
    public PayloadCodec<T> Payload { get; } = payload;
}

/// <summary>
/// A Critical Data payload type (M12 contract §3): one tagged output of a Critical Generator, sent
/// to clients in <c>CriticalData</c>. Built-in tags 200–299, Game tags 10000 and above.
/// </summary>
/// <typeparam name="T">The payload type.</typeparam>
/// <param name="tag">The tag.</param>
/// <param name="name">The payload type's name.</param>
/// <param name="payload">The payload codec.</param>
public sealed class CriticalDataDescriptor<T>(int tag, string name, PayloadCodec<T> payload)
{
    /// <summary>The tag.</summary>
    public int Tag { get; } = tag;

    /// <summary>The payload type's name.</summary>
    public string Name { get; } = name;

    /// <summary>The payload codec.</summary>
    public PayloadCodec<T> Payload { get; } = payload;
}

/// <summary>A data table: rows of a Data Document, keyed by one string field (AST-17).</summary>
/// <typeparam name="TRow">The row type.</typeparam>
/// <param name="name">The camelCase table name.</param>
/// <param name="assetId">The table's Asset ID (<c>table.&lt;kebab-name&gt;</c>).</param>
/// <param name="keyField">The row field that identifies a row.</param>
/// <param name="readRow">The generated JSON row reader.</param>
/// <param name="keyOf">The key of a row.</param>
public sealed class DataTableDescriptor<TRow>(string name, string assetId, string keyField, JsonRowReader<TRow> readRow, Func<TRow, string> keyOf)
{
    /// <summary>The table name.</summary>
    public string Name { get; } = name;

    /// <summary>The Asset ID.</summary>
    public string AssetId { get; } = assetId;

    /// <summary>The key field's name.</summary>
    public string KeyField { get; } = keyField;

    /// <summary>The generated JSON row reader.</summary>
    public JsonRowReader<TRow> ReadRow { get; } = readRow;

    /// <summary>The key of a row.</summary>
    public Func<TRow, string> KeyOf { get; } = keyOf;
}

/// <summary>A server-visible Component: reads its fields from the blob a client sends for it.</summary>
/// <typeparam name="T">The generated data type.</typeparam>
/// <param name="name">The Component name.</param>
/// <param name="readBlob">The generated blob reader (the save-purpose map form).</param>
public sealed class ServerComponentDescriptor<T>(string name, PayloadReader<T> readBlob)
{
    /// <summary>The Component name.</summary>
    public string Name { get; } = name;

    /// <summary>The generated blob reader.</summary>
    public PayloadReader<T> ReadBlob { get; } = readBlob;

    /// <summary>Decodes a blob; throws <see cref="ProtocolMessageException"/> when it does not fit the fields.</summary>
    /// <param name="blob">The stored blob bytes.</param>
    /// <param name="maxDepth">The deepest nesting allowed.</param>
    /// <returns>The value.</returns>
    public T Decode(ReadOnlyMemory<byte> blob, int maxDepth = PayloadCodec<T>.DefaultMaxDepth) =>
        GamePayloadRuntime.Decode(blob, maxDepth, ReadBlob);
}

/// <summary>A Game error a Rule Handler may answer with: a stable code and a String Table key.</summary>
/// <param name="Code">At most 16 characters, e.g. "TOY1001".</param>
/// <param name="Key">At most 128 characters, e.g. "game.errors.notInReach".</param>
public sealed record GameErrorDef(string Code, string Key);

/// <summary>Implemented by each Game's generated <c>GameProtocol</c> class (and the engine's <see cref="EngineActions"/>).</summary>
public interface IGameProtocol
{
    /// <summary>The protocol version of the schema.</summary>
    int ProtocolVersion { get; }

    /// <summary>The schema hash (diagnostics only).</summary>
    string SchemaHash { get; }

    /// <summary>Every tag the protocol defines, with its kind and name (startup validation).</summary>
    IReadOnlyList<GameTagInfo> Tags { get; }

    /// <summary>
    /// Registers the protocol's Critical Data types with
    /// <see cref="Generation.Critical.CriticalDataFormats"/> so <c>CriticalPayload.From</c> and
    /// <c>As</c> find their formatters (M12 §3.3). <c>AddGameProtocol</c> calls it; generated code
    /// implements it when the schema declares <c>criticalData()</c> items, otherwise it does nothing.
    /// </summary>
    void RegisterCriticalData()
    {
    }
}

/// <summary>One tag of a protocol.</summary>
/// <param name="Tag">The tag.</param>
/// <param name="Kind"><c>gameAction</c>, <c>gameEvent</c>, <c>entityMessage</c> or <c>criticalData</c>.</param>
/// <param name="Name">The item's name.</param>
public sealed record GameTagInfo(int Tag, string Kind, string Name);
