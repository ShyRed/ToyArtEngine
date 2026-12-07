using System.Text.RegularExpressions;
using MessagePack;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The shared rules of one Flag scope (M16 contract §18.4, ADR 0104): name validation, the 256-Flag
/// limit, saturating adds and the names changed since the last <c>FlagsChanged</c>. Subclasses keep
/// the values (<see cref="WorldFlagStore"/>, <see cref="PlayerFlagStore"/>). Room thread only.
/// </summary>
/// <param name="checkThread">Throws off the Room thread (TAE8923, Development).</param>
internal abstract partial class FlagStore(Action checkThread) : IWorldFlags
{
    /// <summary>The most Flags in one scope (the <c>FlagsChanged.flags</c> limit).</summary>
    public const int MaxFlags = 256;

    /// <summary>The longest Flag name.</summary>
    public const int MaxNameLength = 64;

    /// <summary>The int32 codec Player Flags are stored with in the Player Save.</summary>
    public static PayloadCodec<int> Int32Codec { get; } = new(
        static (ref MessagePackReader reader) => GamePayloadRuntime.ReadInt32(ref reader, int.MinValue, int.MaxValue),
        static (ref MessagePackWriter writer, int value) => writer.Write(value));

    private readonly SortedSet<string> _changed = new(StringComparer.Ordinal);

    /// <inheritdoc/>
    public IReadOnlyDictionary<string, int> All
    {
        get
        {
            checkThread();
            return Snapshot();
        }
    }

    /// <summary>True when <paramref name="name"/> is a valid Flag (or Signal) name: <c>FLAG_NAME_PATTERN</c>, at most 64 characters.</summary>
    /// <param name="name">The name.</param>
    /// <returns>Whether it is valid.</returns>
    public static bool IsValidName(string? name) => name is { Length: > 0 and <= MaxNameLength } && NamePattern().IsMatch(name);

    /// <summary>Adds with int32 saturation.</summary>
    /// <param name="value">The value.</param>
    /// <param name="delta">The change.</param>
    /// <returns>The clamped sum.</returns>
    public static int SaturatingAdd(int value, int delta) => (int)Math.Clamp((long)value + delta, int.MinValue, int.MaxValue);

    /// <inheritdoc/>
    public int Get(string name)
    {
        checkThread();
        ArgumentNullException.ThrowIfNull(name);
        return TryRead(name, out var value) ? value : 0;
    }

    /// <inheritdoc/>
    public void Set(string name, int value)
    {
        checkThread();
        if (!IsValidName(name))
        {
            throw ServerErrors.InvalidFlag(name ?? "", "the name is not camelCase segments joined by dots of at most 64 characters");
        }

        if (TryRead(name, out var current))
        {
            if (current == value)
            {
                return;
            }
        }
        else if (Count >= MaxFlags)
        {
            throw ServerErrors.InvalidFlag(name, $"the scope already holds {MaxFlags} Flags");
        }

        Write(name, value);
        _changed.Add(name);
        OnChanged(name);
    }

    /// <inheritdoc/>
    public int Add(string name, int delta)
    {
        var value = SaturatingAdd(Get(name), delta);
        Set(name, value);
        return value;
    }

    /// <summary>The names changed since the last call, in name order; clears them.</summary>
    /// <returns>The changed names.</returns>
    public IReadOnlyList<string> TakeChanged()
    {
        if (_changed.Count == 0)
        {
            return [];
        }

        string[] names = [.. _changed];
        _changed.Clear();
        return names;
    }

    /// <summary>Forgets the changed names (a full <c>FlagsChanged</c> replaces them).</summary>
    public void ClearChanged() => _changed.Clear();

    /// <summary>Every Flag by name without the thread check (the Room's own events).</summary>
    /// <returns>A copy.</returns>
    public abstract IReadOnlyDictionary<string, int> Snapshot();

    /// <summary>How many Flags the scope holds.</summary>
    protected abstract int Count { get; }

    /// <summary>Reads one stored value.</summary>
    /// <param name="name">The name.</param>
    /// <param name="value">The value.</param>
    /// <returns>False when never set.</returns>
    protected abstract bool TryRead(string name, out int value);

    /// <summary>Stores one value.</summary>
    /// <param name="name">The name.</param>
    /// <param name="value">The value.</param>
    protected abstract void Write(string name, int value);

    /// <summary>Called after a value changed (persistence tracking).</summary>
    /// <param name="name">The name.</param>
    protected virtual void OnChanged(string name)
    {
    }

    [GeneratedRegex("^[a-z][A-Za-z0-9]*(\\.[a-z][A-Za-z0-9]*)*$", RegexOptions.CultureInvariant)]
    private static partial Regex NamePattern();
}
