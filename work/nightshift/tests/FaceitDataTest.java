package com.nightshift.planner;

import org.json.JSONArray;
import org.json.JSONObject;

/** Runs on the JVM with android.jar on the classpath. Verifies compact CS2 notification formatting and full match scores. */
public final class FaceitDataTest {
    private static int checks;

    private static void eq(String label, String expected, String actual) {
        if (!expected.equals(actual)) {
            throw new AssertionError(label + " expected <" + expected + "> but got <" + actual + ">");
        }
        checks++;
    }

    public static void main(String[] args) throws Exception {
        // 1. Standard win with both scores in "Score" while "Final Score" only has a single number.
        JSONObject item = new JSONObject().put("stats", new JSONObject()
                .put("Match Id", "1-abc")
                .put("Match Finished At", 1766000000L)
                .put("Map", "de_dust2")
                .put("Final Score", "13")
                .put("Score", "13 / 9")
                .put("Result", "1")
                .put("Kills", "25")
                .put("Deaths", "17")
                .put("Assists", "3")
                .put("K/D Ratio", "1.47")
                .put("FACEIT Rating", "1.60"));
        JSONArray parsed = FaceitData.parse(new JSONObject().put("items", new JSONArray().put(item)));
        JSONObject win = parsed.getJSONObject(0);
        eq("prefers full Score over single Final Score", "13 / 9", win.getString("score"));
        eq("win title compact total score", "donk666 · W 13 - 9", FaceitData.notificationTitle("donk666", win));
        eq("win body compact stats", "Dust 2 · 25/17/3 · KD 1.47 · R 1.60", FaceitData.notificationBody(win));
        eq("win summary compact", "W 13 - 9 · Dust 2 · 25/17/3 · KD 1.47 · R 1.60", FaceitData.summary(win));

        // 2. Flipped team order on Win ("9 / 13") and Loss ("13 / 9").
        JSONObject flippedWin = new JSONObject()
                .put("outcome", "Win").put("score", "9 / 13").put("map", "mirage")
                .put("kills", "20").put("deaths", "12").put("assists", "4").put("kd", "1.67");
        eq("flipped win reorients player score first", "donk666 · W 13 - 9", FaceitData.notificationTitle("donk666", flippedWin));
        eq("no rating omitted cleanly", "Mirage · 20/12/4 · KD 1.67", FaceitData.notificationBody(flippedWin));

        JSONObject flippedLoss = new JSONObject()
                .put("outcome", "Loss").put("score", "13 / 9").put("map", "ancient");
        eq("flipped loss reorients player score first", "donk666 · L 9 - 13", FaceitData.notificationTitle("donk666", flippedLoss));

        // 3. Overtime & draw scores.
        JSONObject ot = new JSONObject().put("outcome", "Win").put("score", "14:16").put("map", "inferno").put("enteredRating", "1.32");
        eq("overtime win oriented", "s1mple · W 16 - 14", FaceitData.notificationTitle("s1mple", ot));
        eq("entered rating asterisk preserved", "Inferno · R 1.32*", FaceitData.notificationBody(ot));

        JSONObject draw = new JSONObject().put("outcome", "Draw").put("score", "15 / 15").put("map", "nuke");
        eq("draw score", "s1mple · D 15 - 15", FaceitData.notificationTitle("s1mple", draw));

        // 4. Missing opponent score, null/undefined, live/unknown score cases.
        JSONObject single = new JSONObject().put("outcome", "Win").put("score", "13").put("map", "anubis");
        eq("single score graceful fallback", "donk666 · W 13", FaceitData.notificationTitle("donk666", single));

        JSONObject nullOpp = new JSONObject().put("outcome", "Win").put("score", "13 / null").put("map", "anubis");
        eq("null opponent never leaks", "donk666 · W 13", FaceitData.notificationTitle("donk666", nullOpp));

        JSONObject undefScore = new JSONObject().put("outcome", "Loss").put("score", "undefined").put("map", "overpass");
        eq("undefined score never leaks", "donk666 · L", FaceitData.notificationTitle("donk666", undefScore));

        JSONObject unknownResult = new JSONObject().put("outcome", "").put("score", "7 / 10").put("map", "vertigo");
        eq("unknown outcome keeps score order", "donk666 · 7 - 10", FaceitData.notificationTitle("donk666", unknownResult));

        // 5. Scoreboard playerDetails combines team Final Scores with player team first.
        JSONObject board = new JSONObject().put("rounds", new JSONArray().put(new JSONObject()
                .put("round_stats", new JSONObject().put("Map", "de_mirage").put("Score", "9 / 13"))
                .put("teams", new JSONArray()
                        .put(new JSONObject()
                                .put("team_stats", new JSONObject().put("Final Score", "9"))
                                .put("players", new JSONArray().put(new JSONObject().put("player_id", "opp-1").put("player_stats", new JSONObject()))))
                        .put(new JSONObject()
                                .put("team_stats", new JSONObject().put("Final Score", "13"))
                                .put("players", new JSONArray().put(new JSONObject().put("player_id", "me-1").put("player_stats", new JSONObject().put("MVPs", "5"))))))));
        JSONObject extra = FaceitData.playerDetails(board, "me-1", "mirage");
        eq("scoreboard score puts player team first", "13 / 9", extra.getString("score"));

        // 6. fillMissing upgrades single score to full two-team score.
        JSONObject partialMatch = new JSONObject().put("score", "13");
        FaceitData.fillMissing(partialMatch, extra);
        eq("fillMissing upgrades partial score", "13 / 9", partialMatch.getString("score"));

        System.out.println("Passed " + checks + " FaceitData notification & score checks.");
    }
}
