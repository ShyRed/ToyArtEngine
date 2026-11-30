using System.Globalization;
using System.Text;

namespace ToyArtEngine.Server.Documents;

/// <summary>
/// The text of JavaScript's <c>Number.prototype.toString()</c> (ECMAScript Number::toString, radix 10),
/// which <c>JSON.stringify</c> writes for numbers: the shortest digits that round-trip, plain
/// notation from 1e-6 up to below 1e21, exponent notation (<c>1e-7</c>, <c>1.5e+21</c>) outside it.
/// </summary>
internal static class JavaScriptNumberFormat
{
    /// <summary>Formats a number as JavaScript does.</summary>
    /// <param name="value">The number.</param>
    /// <returns>The JavaScript text, e.g. <c>0.1</c>, <c>1e-7</c>, <c>-0</c> becomes <c>0</c>.</returns>
    public static string Format(double value)
    {
        if (double.IsNaN(value))
        {
            return "NaN";
        }

        if (double.IsInfinity(value))
        {
            return value > 0 ? "Infinity" : "-Infinity";
        }

        if (value == 0)
        {
            return "0";
        }

        var (digits, pointPosition) = ShortestDigits(Math.Abs(value));
        var text = Layout(digits, pointPosition);
        return value < 0 ? "-" + text : text;
    }

    /// <summary>
    /// The shortest round-trip decimal digits of a positive finite number (no leading or trailing
    /// zeros) and n, the position of the decimal point: value = 0.d1d2…dk × 10^n.
    /// </summary>
    private static (string Digits, int PointPosition) ShortestDigits(double value)
    {
        // "R" is the shortest round-trippable form since .NET Core 3.0, e.g. "1E-07", "123.456", "1.5E+21".
        var text = value.ToString("R", CultureInfo.InvariantCulture);
        var exponent = 0;
        var exponentIndex = text.IndexOf('E', StringComparison.Ordinal);
        if (exponentIndex >= 0)
        {
            exponent = int.Parse(text.AsSpan(exponentIndex + 1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture);
            text = text[..exponentIndex];
        }

        var dot = text.IndexOf('.', StringComparison.Ordinal);
        var digits = dot >= 0 ? text.Remove(dot, 1) : text;
        var pointPosition = (dot >= 0 ? dot : text.Length) + exponent;
        var leadingZeros = 0;
        while (leadingZeros < digits.Length - 1 && digits[leadingZeros] == '0')
        {
            leadingZeros++;
        }

        return (digits[leadingZeros..].TrimEnd('0'), pointPosition - leadingZeros);
    }

    /// <summary>Steps 6–10 of ECMAScript Number::toString for digits d1…dk and point position n.</summary>
    private static string Layout(string digits, int n)
    {
        var k = digits.Length;
        if (k <= n && n <= 21)
        {
            return digits + new string('0', n - k);
        }

        if (0 < n && n <= 21)
        {
            return digits[..n] + "." + digits[n..];
        }

        if (-6 < n && n <= 0)
        {
            return "0." + new string('0', -n) + digits;
        }

        var exponent = n - 1;
        var builder = new StringBuilder();
        builder.Append(digits[0]);
        if (k > 1)
        {
            builder.Append('.').Append(digits, 1, k - 1);
        }

        builder.Append('e').Append(exponent < 0 ? '-' : '+').Append(Math.Abs(exponent).ToString(CultureInfo.InvariantCulture));
        return builder.ToString();
    }
}
