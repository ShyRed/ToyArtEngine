using System.Text.Json;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>Small <see cref="JsonElement"/> readers of the kit's Data Documents; every problem throws <see cref="InvalidDataException"/>.</summary>
internal static class KitJson
{
    /// <summary>Throws <see cref="InvalidDataException"/> with <paramref name="problem"/> unless <paramref name="condition"/> holds.</summary>
    /// <param name="condition">The condition.</param>
    /// <param name="problem">What is wrong.</param>
    public static void Require(bool condition, string problem)
    {
        if (!condition)
        {
            throw new InvalidDataException(problem);
        }
    }

    /// <summary>A string property, or null when absent or not a string.</summary>
    /// <param name="element">The object.</param>
    /// <param name="name">The property.</param>
    /// <returns>The value.</returns>
    public static string? String(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    /// <summary>A string or null property (absent = null); anything else is a problem.</summary>
    /// <param name="element">The object.</param>
    /// <param name="name">The property.</param>
    /// <returns>The value.</returns>
    public static string? OptionalString(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        Require(value.ValueKind == JsonValueKind.String, $"\"{name}\" is not a string or null");
        return value.GetString();
    }

    /// <summary>The non-empty <c>id</c> of an object.</summary>
    /// <param name="element">The object.</param>
    /// <param name="what">What it is, for the problem text.</param>
    /// <returns>The id.</returns>
    public static string Id(JsonElement element, string what)
    {
        Require(element.ValueKind == JsonValueKind.Object, $"{what} is not an object");
        var id = String(element, "id");
        Require(id is { Length: > 0 }, $"{what} has no id");
        return id!;
    }

    /// <summary>A finite number property, or <paramref name="fallback"/> when absent.</summary>
    /// <param name="element">The object.</param>
    /// <param name="name">The property.</param>
    /// <param name="fallback">The value when absent.</param>
    /// <returns>The value.</returns>
    public static double Number(JsonElement element, string name, double fallback)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return fallback;
        }

        Require(value.ValueKind == JsonValueKind.Number && double.IsFinite(value.GetDouble()), $"\"{name}\" is not a finite number");
        return value.GetDouble();
    }

    /// <summary>A required int32 property.</summary>
    /// <param name="element">The object.</param>
    /// <param name="name">The property.</param>
    /// <returns>The value.</returns>
    public static int Int32(JsonElement element, string name)
    {
        Require(element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var number), $"\"{name}\" is not an int32");
        return value.GetInt32();
    }
}
