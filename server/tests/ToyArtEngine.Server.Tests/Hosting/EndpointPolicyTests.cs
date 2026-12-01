using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Realtime;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Hosting;

/// <summary>
/// S4: every mapped engine endpoint declares a policy, either AllowAnonymous on the allow-listed
/// routes or one of <see cref="ToyArtPolicies"/>; this route-table test fails on any other.
/// </summary>
public sealed class EndpointPolicyTests(ToyArtTestHost host) : IClassFixture<ToyArtTestHost>
{
    [Fact]
    public void EveryEngineEndpointDeclaresAnAllowedPolicy()
    {
        _ = host.Server; // Starts the DevHost.
        var endpoints = host.Services.GetRequiredService<EndpointDataSource>().Endpoints;

        Assert.NotEmpty(endpoints);
        Assert.Empty(EndpointPolicies.Violations(endpoints));
    }

    [Fact]
    public void TheRealtimeEndpointIsAnonymousBecauseHelloAuthenticates()
    {
        _ = host.Server; // Starts the DevHost.
        var realtime = host.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Single(endpoint => endpoint.RoutePattern.RawText == RealtimeEndpoints.Path);

        Assert.NotNull(realtime.Metadata.GetMetadata<IAllowAnonymous>());
        Assert.Contains(RealtimeEndpoints.Path, EndpointPolicies.AnonymousRoutes);
    }

    [Fact]
    public async Task TheCheckCatchesMissingUnknownAndMisplacedPolicies()
    {
        await using var app = await EngineApp.StartAsync(configureApp: game =>
        {
            game.MapGet("/api/game/open", () => "x");
            game.MapGet("/api/game/anonymous", () => "x").AllowAnonymous();
            game.MapGet("/api/game/custom", () => "x").RequireAuthorization("game:custom");
            game.MapGet("/api/game/player", () => "x").RequireAuthorization(ToyArtPolicies.Player);
        });
        var endpoints = app.Service<EndpointDataSource>().Endpoints;

        var violations = EndpointPolicies.Violations(endpoints);

        Assert.Equal(3, violations.Count);
        Assert.Contains(violations, violation => violation.StartsWith("/api/game/open ", StringComparison.Ordinal));
        Assert.Contains(violations, violation => violation.StartsWith("/api/game/anonymous ", StringComparison.Ordinal));
        Assert.Contains(violations, violation => violation.StartsWith("/api/game/custom ", StringComparison.Ordinal));
    }
}
