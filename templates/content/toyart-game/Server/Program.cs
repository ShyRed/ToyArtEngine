using ToyArtEngine.Server;

var builder = WebApplication.CreateSlimBuilder(args);

builder.Services.AddToyArt(options =>
    builder.Configuration.GetSection(ToyArtOptions.SectionName).Bind(options));

var app = builder.Build();

app.MapToyArt();

app.Run();
