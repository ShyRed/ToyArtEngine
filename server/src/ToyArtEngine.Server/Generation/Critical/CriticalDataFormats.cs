using System.Collections.Concurrent;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>
/// The Critical Data formatters by type and by tag, which <see cref="CriticalPayload"/> encodes and
/// decodes with. The engine's built-in payloads (<see cref="TerrainData"/>, <see cref="LayoutData"/>,
/// <see cref="PlacementData"/>, <see cref="WalkableData"/>) are registered on first use; a Game's are registered from its
/// generated <c>GameProtocol</c> descriptors (<see cref="Register{T}"/>). Registration is
/// idempotent per (type, tag) and thread-safe.
/// </summary>
public static class CriticalDataFormats
{
    private static readonly ConcurrentDictionary<Type, Format> ByType = new();
    private static readonly ConcurrentDictionary<int, Format> ByTag = new();

    static CriticalDataFormats()
    {
        Register(EngineActions.TerrainDataDescriptor);
        Register(EngineActions.LayoutDataDescriptor);
        Register(EngineActions.PlacementDataDescriptor);
        Register(EngineActions.WalkableDataDescriptor);
    }

    /// <summary>Registers the codec of a generated Critical Data type.</summary>
    /// <typeparam name="T">The generated type.</typeparam>
    /// <param name="descriptor">Its generated descriptor.</param>
    /// <exception cref="InvalidOperationException">The tag or type is registered for another type or tag.</exception>
    public static void Register<T>(CriticalDataDescriptor<T> descriptor) where T : class
    {
        ArgumentNullException.ThrowIfNull(descriptor);
        var codec = descriptor.Payload;
        var format = new Format(
            descriptor.Tag,
            typeof(T),
            data => codec.Encode((T)data),
            bytes => codec.Decode(bytes));
        var byTag = ByTag.GetOrAdd(descriptor.Tag, format);
        var byType = ByType.GetOrAdd(typeof(T), format);
        if (byTag.Type != typeof(T) || byType.Tag != descriptor.Tag)
        {
            throw new InvalidOperationException(string.Create(
                System.Globalization.CultureInfo.InvariantCulture,
                $"Critical Data tag {descriptor.Tag} ({typeof(T).FullName}) clashes with tag {byType.Tag} ({byTag.Type.FullName})."));
        }
    }

    /// <summary>The format of a type, or null.</summary>
    internal static Format? ForType(Type type) => ByType.TryGetValue(type, out var format) ? format : null;

    /// <summary>The format of a tag, or null.</summary>
    internal static Format? ForTag(int tag) => ByTag.TryGetValue(tag, out var format) ? format : null;

    /// <summary>One registered Critical Data type.</summary>
    /// <param name="Tag">Its tag.</param>
    /// <param name="Type">Its generated type.</param>
    /// <param name="Encode">Encodes an instance.</param>
    /// <param name="Decode">Decodes bytes.</param>
    internal sealed record Format(int Tag, Type Type, Func<object, byte[]> Encode, Func<ReadOnlyMemory<byte>, object> Decode);
}
