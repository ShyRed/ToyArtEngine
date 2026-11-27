using ToyArtEngine.Server;

var builder = WebApplication.CreateSlimBuilder(args);

// The configuration binder source generator (enabled by PublishAot) keeps this binding AOT safe.
builder.Services.AddToyArt(options =>
    builder.Configuration.GetSection(ToyArtOptions.SectionName).Bind(options));

var app = builder.Build();

app.MapToyArt();

app.Run();

/// <summary>Entry point; public and partial so integration tests can use <c>WebApplicationFactory&lt;Program&gt;</c>.</summary>
public partial class Program;
