using System.Diagnostics.CodeAnalysis;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>The kind of a Critical Generator parameter (M12 contract §4.2).</summary>
public enum CriticalParamKind
{
    /// <summary>A whole number (read with <see cref="CriticalParams.Integer"/>).</summary>
    [SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "The M12 contract names the param kinds and their readers.")]
    Integer,

    /// <summary>A number, converted to an integer with <see cref="CriticalParams.Scaled"/>.</summary>
    Number,

    /// <summary>true or false.</summary>
    Boolean,

    /// <summary>Text of at most 256 characters.</summary>
    [SuppressMessage("Naming", "CA1720:Identifier contains type name", Justification = "The M12 contract names the param kinds and their readers.")]
    String,

    /// <summary>One of <see cref="CriticalParamSpec.Values"/> (read with <see cref="CriticalParams.String"/>).</summary>
    Enum,

    /// <summary>Any JSON of at most 16 KB (read with <see cref="CriticalParams.Json"/>).</summary>
    Json,
}

/// <summary>One parameter. Number params carry an optional unit ("m", "deg", "%").</summary>
/// <param name="Name">camelCase name; the key in a step's params and in overrides <c>&lt;stepId&gt;.&lt;name&gt;</c>.</param>
/// <param name="Kind">The value kind.</param>
/// <param name="Doc">One sentence for the catalog and the editor.</param>
/// <param name="Default">The default value as canonical JSON text.</param>
/// <param name="Min">Inclusive minimum of an Integer or Number param.</param>
/// <param name="Max">Inclusive maximum of an Integer or Number param.</param>
/// <param name="Unit">Display unit of a Number param.</param>
/// <param name="Values">The values of an Enum param.</param>
public sealed record CriticalParamSpec(
    string Name,
    CriticalParamKind Kind,
    string Doc,
    JsonValueText Default,
    double? Min = null,
    double? Max = null,
    string? Unit = null,
    IReadOnlyList<string>? Values = null);

/// <summary>Canonical JSON text of one value: <c>"4"</c>, <c>"\"felt\""</c>, <c>"true"</c>.</summary>
/// <param name="Text">The canonical JSON text.</param>
public sealed record JsonValueText(string Text)
{
    /// <summary>An integer value.</summary>
    /// <param name="value">The value.</param>
    /// <returns>Its JSON text.</returns>
    public static JsonValueText Of(long value) =>
        new(value.ToString(System.Globalization.CultureInfo.InvariantCulture));

    /// <summary>A boolean value.</summary>
    /// <param name="value">The value.</param>
    /// <returns>Its JSON text.</returns>
    public static JsonValueText Of(bool value) => new(value ? "true" : "false");

    /// <summary>A string value (JSON-escaped).</summary>
    /// <param name="value">The value.</param>
    /// <returns>Its JSON text.</returns>
    public static JsonValueText Of(string value) =>
        new("\"" + System.Text.Json.JsonEncodedText.Encode(value, System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping) + "\"");

    /// <inheritdoc/>
    public override string ToString() => Text;
}
