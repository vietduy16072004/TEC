package com.vietduy.tec;

import java.util.Collections;
import org.junit.Test;
import static org.junit.Assert.*;

public class SpotifyMatchTest {
    private final SpotifyMatch match = SpotifyMatch.INSTANCE;
    private Boolean control(String action, String label, boolean player, boolean playlist) {
        return match.control(action, Collections.singletonList(label), player, playlist, "us");
    }

    @Test public void matchWholePlaylistName() {
        assertTrue(match.row("us, playlist • owner", "us"));
        assertTrue(match.row("us, danh sách phát, owner", "us"));
        assertFalse(match.row("us hits, playlist • owner", "us"));
        assertFalse(match.row("us, album", "us"));
    }

    @Test public void distinguishPlayers() {
        assertEquals(Boolean.TRUE, control("playList", "play us", false, true));
        assertNull(control("playList", "play", true, false));
        assertEquals(Boolean.TRUE, control("resume", "phát", true, false));
        assertEquals(Boolean.FALSE, control("resume", "pause", true, false));
        assertNull(control("resume", "play", false, true));
        assertNull(control("resume", "open", true, false));
    }

    @Test public void navigation() {
        assertEquals(Boolean.TRUE, control("next", "tiếp theo", true, false));
        assertEquals(Boolean.TRUE, control("previous", "previous track", true, false));
        assertNull(control("previous", "next", true, false));
        assertEquals(Integer.valueOf(98), match.seconds("1:38"));
        assertNull(match.seconds(null));
    }
}
