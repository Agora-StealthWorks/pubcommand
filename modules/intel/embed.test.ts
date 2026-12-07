import { describe, expect, it } from "vitest";
import { videoEmbed } from "./embed";

describe("videoEmbed", () => {
  it("plays Wistia, YouTube, Vimeo and Brightcove in their own players", () => {
    expect(videoEmbed("https://fast.wistia.com/medias/qr5r81sqj5")).toEqual({ kind: "iframe", src: "https://fast.wistia.net/embed/iframe/qr5r81sqj5" });
    expect(videoEmbed("https://fast.wistia.net/embed/iframe/ABC123def")).toEqual({ kind: "iframe", src: "https://fast.wistia.net/embed/iframe/abc123def" });
    expect(videoEmbed("https://paradigm.wistia.com/medias/abc123def")?.src).toBe("https://fast.wistia.net/embed/iframe/abc123def");
    expect(videoEmbed("https://www.youtube.com/watch?v=wLyh5fSTLLw")?.src).toBe("https://www.youtube-nocookie.com/embed/wLyh5fSTLLw");
    expect(videoEmbed("https://youtu.be/wLyh5fSTLLw")?.src).toBe("https://www.youtube-nocookie.com/embed/wLyh5fSTLLw");
    expect(videoEmbed("https://vimeo.com/123456789/abcdef12")?.src).toBe("https://player.vimeo.com/video/123456789?h=abcdef12");
    expect(videoEmbed("https://player.vimeo.com/video/123456789")?.src).toBe("https://player.vimeo.com/video/123456789");
    expect(videoEmbed("https://players.brightcove.net/6415665063001/default_default/index.html?videoId=6365421432112")?.src).toBe(
      "https://players.brightcove.net/6415665063001/default_default/index.html?videoId=6365421432112",
    );
  });

  it("plays a direct https video file", () => {
    expect(videoEmbed("https://cdn.example.com/promo/vsl.mp4")).toEqual({ kind: "file", src: "https://cdn.example.com/promo/vsl.mp4" });
  });

  it("gives nothing for hosts without a public player, bad URLs and scripts", () => {
    expect(videoEmbed("https://fast.vidalytics.com/embeds/abc/def/")).toBeNull();
    expect(videoEmbed("https://fast.wistia.net/embed/channel/abcdef123")).toBeNull();
    expect(videoEmbed("https://fast.wistia.com/embed/abc123def.js")?.src).toBe("https://fast.wistia.net/embed/iframe/abc123def");
    expect(videoEmbed("https://www.youtube.com/embed/videoseries?list=PL123")).toBeNull();
    expect(videoEmbed("https://vimeo.com/channels/staffpicks")).toBeNull();
    expect(videoEmbed("https://fast.wistia.com.evil.com/medias/abc123def")).toBeNull();
    expect(videoEmbed("https://cdn.example.com/vsl.mov")).toBeNull();
    expect(videoEmbed("https://cdn.jwplayer.com/v2/media/abcd1234")).toBeNull();
    expect(videoEmbed("javascript:alert(1)")).toBeNull();
    expect(videoEmbed("not a url")).toBeNull();
    expect(videoEmbed(null)).toBeNull();
    expect(videoEmbed("http://cdn.example.com/vsl.mp4")).toBeNull();
  });
});
