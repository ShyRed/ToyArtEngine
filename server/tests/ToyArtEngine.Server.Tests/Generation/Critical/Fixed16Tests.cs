using ToyArtEngine.Server.Generation.Critical;
using Xunit;

namespace ToyArtEngine.Server.Tests.Generation.Critical;

/// <summary>M12 contract §4.5: Q16.16 fixed point, integer only.</summary>
public sealed class Fixed16Tests
{
    [Theory]
    [InlineData(1000, 65536)]
    [InlineData(1500, 98304)]
    [InlineData(1, 66)] // 65.536 rounds up
    [InlineData(-1, -66)] // half away from zero, mirrored
    [InlineData(0, 0)]
    [InlineData(-2500, -163840)]
    public void FromMilliRoundsHalfAwayFromZero(long milli, int raw) =>
        Assert.Equal(raw, Fixed16.FromMilli(milli).Raw);

    [Fact]
    public void FromMilliRefusesValuesOutsideQ16() =>
        Assert.Throws<OverflowException>(() => Fixed16.FromMilli(40_000_000));

    [Theory]
    [InlineData(65536, 1000)]
    [InlineData(32768, 500)]
    [InlineData(1, 0)]
    [InlineData(33, 1)] // 0.5035 → 1
    [InlineData(-33, -1)]
    [InlineData(-98304, -1500)]
    public void ToMilliRoundsHalfAwayFromZero(int raw, int milli) =>
        Assert.Equal(milli, new Fixed16(raw).ToMilli());

    [Fact]
    public void MilliRoundTripsForEveryThousandthInARange()
    {
        for (var milli = -5000; milli <= 5000; milli++)
        {
            Assert.Equal(milli, Fixed16.FromMilli(milli).ToMilli());
        }
    }

    [Fact]
    public void OperatorsFollowTheContractFormulas()
    {
        var a = Fixed16.FromMilli(2500);
        var b = Fixed16.FromMilli(-1250);

        Assert.Equal(Fixed16.FromMilli(1250), a + b);
        Assert.Equal(Fixed16.FromMilli(3750), a - b);
        Assert.Equal((int)(((long)a.Raw * b.Raw) >> 16), (a * b).Raw);
        Assert.Equal((int)(((long)a.Raw << 16) / b.Raw), (a / b).Raw);
        Assert.Equal(Fixed16.FromInt(-2), a / b);
        Assert.Equal(Fixed16.One, Fixed16.FromInt(1));
    }

    [Fact]
    public void LerpHitsBothEndsExactly()
    {
        var a = Fixed16.FromMilli(-3217);
        var b = Fixed16.FromMilli(8125);

        Assert.Equal(a, Fixed16.Lerp(a, b, Fixed16.Zero));
        Assert.Equal(b, Fixed16.Lerp(a, b, Fixed16.One));
        Assert.Equal(Fixed16.FromInt(5), Fixed16.Lerp(Fixed16.FromInt(4), Fixed16.FromInt(6), new Fixed16(Fixed16.OneRaw / 2)));
    }

    [Fact]
    public void SmoothStepIsFlatAtTheEndsAndHalfInTheMiddle()
    {
        Assert.Equal(Fixed16.Zero, Fixed16.SmoothStep(Fixed16.Zero));
        Assert.Equal(Fixed16.One, Fixed16.SmoothStep(Fixed16.One));
        Assert.Equal(new Fixed16(Fixed16.OneRaw / 2), Fixed16.SmoothStep(new Fixed16(Fixed16.OneRaw / 2)));
        Assert.Equal(Fixed16.Zero, Fixed16.SmoothStep(Fixed16.FromInt(-1)));
        Assert.Equal(Fixed16.One, Fixed16.SmoothStep(Fixed16.FromInt(2)));

        var previous = -1;
        for (var raw = 0; raw <= Fixed16.OneRaw; raw += 97)
        {
            var value = Fixed16.SmoothStep(new Fixed16(raw)).Raw;
            Assert.True(value >= previous, $"SmoothStep falls at raw {raw}");
            previous = value;
        }
    }
}
