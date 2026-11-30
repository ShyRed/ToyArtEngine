using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Health;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>SRV-01, SRV-28: the hosting API on a slim builder and its extension points.</summary>
public sealed class HostingExtensionsTests
{
    [Fact]
    public async Task ASlimBuilderBecomesAGameServer()
    {
        await using var app = await EngineApp.StartAsync();
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/healthz", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public void ASecondAddToyArtEngineThrows()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.AddToyArtEngine();

        var error = Assert.Throws<InvalidOperationException>(() => builder.AddToyArtEngine());

        Assert.Equal("AddToyArtEngine was already called", error.Message);
    }

    [Fact]
    public void MapToyArtEngineWithoutAddToyArtEngineThrows()
    {
        var app = WebApplication.CreateSlimBuilder().Build();

        Assert.Throws<InvalidOperationException>(() => app.MapToyArtEngine());
    }

    [Fact]
    public async Task GameEndpointsMappedAfterMapToyArtEngineAreRoutedNotFallenBackFrom()
    {
        await using var app = await EngineApp.StartAsync(configureApp: game =>
        {
            game.MapGet("/api/game/hello", () => "hello").AllowAnonymous();
            game.MapGet("/api/game/me", () => "me").RequireAuthorization(ToyArtPolicies.Player);
        });
        using var client = app.CreateClient();

        var hello = await client.GetStringAsync(new Uri("/api/game/hello", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal("hello", hello);
        var endpoints = app.App.Services.GetRequiredService<Microsoft.AspNetCore.Routing.EndpointDataSource>().Endpoints;
        var me = Assert.Single(endpoints, endpoint => endpoint.DisplayName?.Contains("/api/game/me", StringComparison.Ordinal) == true);
        Assert.Equal(ToyArtPolicies.Player, me.Metadata.GetMetadata<IAuthorizeData>()?.Policy);
    }

    [Fact]
    public async Task ACustomAuthProviderIsRegistered()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine => engine.AddAuthProvider<FakeAuthProvider>());

        Assert.Contains(app.App.Services.GetServices<IAuthProvider>(), provider => provider is FakeAuthProvider);
    }

    [Fact]
    public async Task ACustomReadinessCheckJoinsReadyz()
    {
        await using var app = await EngineApp.StartAsync(configureBuilder: engine => engine.AddReadinessCheck<GeneratorsCheck>());
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/readyz", UriKind.Relative), TestContext.Current.CancellationToken);

        using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken));
        var names = json.RootElement.GetProperty("checks").EnumerateArray().Select(check => check.GetProperty("name").GetString()).ToList();
        Assert.Equal(["database", "generators"], names);
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }

    [Fact]
    public async Task AnUnhandledExceptionBecomesTae8504WithoutTheExceptionText()
    {
        await using var app = await EngineApp.StartAsync("Production", configureApp: game =>
            game.MapGet("/api/game/boom", (Func<string>)(() => throw new InvalidOperationException("secret detail"))).AllowAnonymous());
        using var client = app.CreateClient();

        using var response = await client.GetAsync(new Uri("/api/game/boom", UriKind.Relative), TestContext.Current.CancellationToken);

        Assert.Equal(HttpStatusCode.InternalServerError, response.StatusCode);
        Assert.Equal("application/problem+json", response.Content.Headers.ContentType?.MediaType);
        var body = await response.Content.ReadAsStringAsync(TestContext.Current.CancellationToken);
        Assert.Contains("\"code\":\"TAE8504\"", body, StringComparison.Ordinal);
        Assert.DoesNotContain("secret detail", body, StringComparison.Ordinal);
        Assert.Single(app.Logs.Lines, line => line.Level == Microsoft.Extensions.Logging.LogLevel.Error && line.Message.StartsWith("TAE8504", StringComparison.Ordinal));
    }

    private sealed class FakeAuthProvider : IAuthProvider
    {
        public string Name => "fake";

        public ValueTask<AuthProviderResult> SignInAsync(AuthProviderRequest request, CancellationToken cancellationToken) =>
            ValueTask.FromResult(AuthProviderResult.Failure("TAE8601"));
    }

    private sealed class GeneratorsCheck : IReadinessCheck
    {
        public string Name => "generators";

        public ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken) => ValueTask.FromResult(true);
    }
}
