using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using Xunit;

namespace ToyArtEngine.Server.Tests.Auth;

/// <summary>The password policy (§9.2): length, not the username, not breached; every failing rule is one problem.</summary>
public sealed class PasswordPolicyTests
{
    [Fact]
    public async Task AGoodPasswordHasNoProblems()
    {
        Assert.Empty(await Policy().CheckAsync("correct horse battery", "alice", TestContext.Current.CancellationToken));
    }

    [Fact]
    public async Task TooShortAndTooLongPasswordsAreRejected()
    {
        var policy = Policy();
        var cancellationToken = TestContext.Current.CancellationToken;

        var tooShort = Assert.Single(await policy.CheckAsync("123456789", "alice", cancellationToken));
        var tooLong = Assert.Single(await policy.CheckAsync(new string('x', 129), "alice", cancellationToken));

        Assert.Equal(("password", "must have at least 10 characters"), (tooShort.Path, tooShort.Message));
        Assert.Equal("must have at most 128 characters", tooLong.Message);
        Assert.Empty(await policy.CheckAsync(new string('x', 10), "alice", cancellationToken));
        Assert.Empty(await policy.CheckAsync(new string('x', 128), "alice", cancellationToken));
    }

    [Fact]
    public async Task TheConfiguredMinimumLengthApplies()
    {
        var policy = Policy(minLength: 16);

        var problem = Assert.Single(await policy.CheckAsync("fifteen chars!!", "alice", TestContext.Current.CancellationToken));

        Assert.Equal("must have at least 16 characters", problem.Message);
    }

    [Fact]
    public async Task APasswordEqualToTheUsernameIsRejectedCaseInsensitively()
    {
        var problem = Assert.Single(await Policy().CheckAsync("LongUsername1", "longusername1", TestContext.Current.CancellationToken));

        Assert.Equal("must not equal the username", problem.Message);
    }

    [Fact]
    public async Task ABreachedPasswordIsRejectedWhenACheckIsRegistered()
    {
        var policy = Policy(breached: new FixedBreachList("password1234"));
        var cancellationToken = TestContext.Current.CancellationToken;

        var problem = Assert.Single(await policy.CheckAsync("password1234", "alice", cancellationToken));

        Assert.Equal("is known from a data breach", problem.Message);
        Assert.Empty(await policy.CheckAsync("another long one", "alice", cancellationToken));
    }

    [Fact]
    public async Task EveryFailingRuleIsOneProblem()
    {
        var policy = Policy(breached: new FixedBreachList("bob"));

        var problems = await policy.CheckAsync("bob", "bob", TestContext.Current.CancellationToken);

        Assert.Equal(3, problems.Count);
        Assert.All(problems, problem => Assert.Equal("password", problem.Path));
    }

    private static PasswordPolicy Policy(int minLength = 10, IBreachedPasswordCheck? breached = null)
    {
        var options = new ToyArtOptions();
        options.Auth.PasswordMinLength = minLength;
        var services = new ServiceCollection();
        if (breached is not null)
        {
            services.AddSingleton(breached);
        }

        return new PasswordPolicy(Options.Create(options), services.BuildServiceProvider());
    }

    private sealed class FixedBreachList(string breached) : IBreachedPasswordCheck
    {
        public ValueTask<bool> IsBreachedAsync(string password, CancellationToken cancellationToken) =>
            ValueTask.FromResult(password == breached);
    }
}
