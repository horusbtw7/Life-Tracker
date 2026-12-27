package com.nightshift.planner;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import javax.net.ssl.HttpsURLConnection;

/** The only network client in the planner. No external URLs or planner data are accepted. */
final class FaceitData {
    static class ResponseError extends IOException {
        final int status;
        final int retry;
        ResponseError(int status,int retry) { this.status=status; this.retry=retry; }
    }
    private static JSONObject get(String route,String token) throws Exception {
        HttpsURLConnection c=(HttpsURLConnection)new URL("https://open.faceit.com/data/v4/"+route).openConnection();
        c.setConnectTimeout(9000);
        c.setReadTimeout(12000);
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setRequestProperty("Accept","application/json");
        c.setRequestProperty("Authorization","Bearer "+token);
        try {
            int code=c.getResponseCode();
            if(code!=200)throw new ResponseError(code,c.getHeaderFieldInt("Retry-After",60));
            StringBuilder body=new StringBuilder();
            try(BufferedReader reader=new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))){
                char[] buf=new char[4096]; int n;
                while((n=reader.read(buf))!=-1){
                    if(body.length()+n>2_000_000)throw new IOException("Response too large");
                    body.append(buf,0,n);
                }
            }
            return new JSONObject(body.toString());
        }finally{c.disconnect();}
    }
    static JSONObject resolve(String nickname,String token)throws Exception{
        if(!nickname.matches("[A-Za-z0-9_-]{1,32}"))throw new JSONException("Nickname");
        JSONObject profile=get("players?nickname="+nickname+"&game=cs2",token);
        String id=profile.getString("player_id");
        if(!id.matches("[a-zA-Z0-9-]{1,80}"))throw new JSONException("Player ID");
        JSONObject games=profile.optJSONObject("games");
        JSONObject cs=games==null?null:games.optJSONObject("cs2");
        return new JSONObject().put("id",id).put("nickname",profile.optString("nickname",nickname))
                .put("elo",cs==null?0:cs.optInt("faceit_elo"));
    }
    static JSONArray history(String id,String token)throws Exception{
        if(!id.matches("[a-zA-Z0-9-]{1,80}"))throw new JSONException("Player ID");
        final String route="players/"+id+"/games/cs2/stats?offset=0";
        return loadPages(System.currentTimeMillis(),(from,to,limit)->get(route+"&limit="+limit+"&from="+from+"&to="+to,token));
    }
    static final long DAY=86400000L;
    interface PageSource { JSONObject fetch(long from,long to,int limit)throws Exception; }
    // A timestamp cursor avoids the offset ceiling for busy players.
    static JSONArray loadPages(long now,PageSource source)throws Exception{
        final long cutoff=now-3*DAY;
        long until=now;
        JSONArray all=new JSONArray();
        Set<String> ids=new HashSet<>();
        int limit=20;
        while(until>=cutoff){
            JSONObject page=source.fetch(cutoff,until,limit);
            JSONArray sorted=parse(page);
            long oldest=until+1;
            for(int i=0;i<sorted.length();i++){
                JSONObject match=sorted.getJSONObject(i);
                long at=match.getLong("finished");
                oldest=Math.min(oldest,at);
                if(at>=cutoff&&at<=until&&ids.add(match.getString("id")))all.put(match);
            }
            if(page.getJSONArray("items").length()<limit||oldest>until||oldest<=cutoff)break;
            until=oldest-1;
            limit=100;
        }
        return all;
    }
    static JSONObject scoreboard(String matchId,String token)throws Exception{
        if(!matchId.matches("[A-Za-z0-9_-]{1,80}"))throw new JSONException("Match ID");
        return get("matches/"+matchId+"/stats",token);
    }
    private static String value(JSONObject o,String... keys){
        for(String key:keys)if(!o.isNull(key)){
            String v=o.optString(key,"").trim();
            if(!v.isEmpty() && !v.equalsIgnoreCase("null") && !v.equalsIgnoreCase("undefined"))
                return v.substring(0,Math.min(80,v.length()));
        }
        return "";
    }
    private static int[] parseScorePair(String raw){
        if(raw==null)return null;
        String clean=raw.trim();
        if(clean.isEmpty()||clean.equalsIgnoreCase("null")||clean.equalsIgnoreCase("undefined"))return null;
        java.util.regex.Matcher pair=java.util.regex.Pattern.compile("^(\\d{1,3})\\s*[:/\\-]\\s*(\\d{1,3})$").matcher(clean);
        if(pair.matches())return new int[]{Integer.parseInt(pair.group(1)),Integer.parseInt(pair.group(2))};
        return null;
    }
    static boolean hasBothScores(String raw){
        return parseScorePair(raw)!=null;
    }
    private static String parseSingleScore(String raw){
        if(raw==null)return "";
        String clean=raw.trim();
        if(clean.isEmpty()||clean.equalsIgnoreCase("null")||clean.equalsIgnoreCase("undefined"))return "";
        java.util.regex.Matcher one=java.util.regex.Pattern.compile("^(\\d{1,3})$").matcher(clean);
        if(one.matches())return one.group(1);
        java.util.regex.Matcher partial=java.util.regex.Pattern.compile("^(\\d{1,3})\\s*[:/\\-]\\s*(?:null|undefined)?$",java.util.regex.Pattern.CASE_INSENSITIVE).matcher(clean);
        if(partial.matches())return partial.group(1);
        java.util.regex.Matcher rightOnly=java.util.regex.Pattern.compile("^(?:null|undefined)?\\s*[:/\\-]\\s*(\\d{1,3})$",java.util.regex.Pattern.CASE_INSENSITIVE).matcher(clean);
        if(rightOnly.matches())return rightOnly.group(1);
        return "";
    }
    private static String parseScore(JSONObject s){
        String primary=value(s,"Score");
        String secondary=value(s,"Final Score");
        if(hasBothScores(primary))return primary;
        if(hasBothScores(secondary))return secondary;
        String single=parseSingleScore(primary);
        if(!single.isEmpty())return single;
        single=parseSingleScore(secondary);
        if(!single.isEmpty())return single;
        return !primary.isEmpty()?primary:secondary;
    }
    static String formatScore(String raw,String outcome){
        int[] pair=parseScorePair(raw);
        if(pair!=null){
            int a=pair[0],b=pair[1];
            // FACEIT history orders Score by team 1 / team 2; orient player's side first when result is known.
            if(("Win".equalsIgnoreCase(outcome)&&a<b)||("Loss".equalsIgnoreCase(outcome)&&a>b)){
                int tmp=a;a=b;b=tmp;
            }
            return a+" - "+b;
        }
        return parseSingleScore(raw);
    }
    static String formatMap(String raw){
        if(raw==null)return "";
        String clean=raw.trim().replaceFirst("(?i)^de_","");
        if(clean.isEmpty()||clean.equalsIgnoreCase("null")||clean.equalsIgnoreCase("undefined"))return "";
        if(clean.equalsIgnoreCase("dust2"))return "Dust 2";
        return Character.toUpperCase(clean.charAt(0))+clean.substring(1);
    }
    private static String rating(JSONObject stats) {
        if(stats==null)return "";
        String raw="";
        for(java.util.Iterator<String> keys=stats.keys();keys.hasNext();){
            String key=keys.next(),normalized=key.toLowerCase(java.util.Locale.ROOT).replaceAll("[^a-z0-9]","");
            if(!normalized.equals("faceitrating")&&!normalized.equals("rating"))continue;
            JSONObject nested=stats.optJSONObject(key);
            String value=nested==null?value(stats,key):value(nested,"value","rating");
            if(!value.matches("[0-9](?:[.,][0-9]+)?"))continue;
            raw=value;
            if(normalized.equals("faceitrating"))break;
        }
        if(raw.isEmpty())return "";
        return String.format(java.util.Locale.ROOT,"%.2f",Double.parseDouble(raw.replace(',','.')));
    }
    private static JSONObject details(JSONObject s)throws JSONException{
        return new JSONObject().put("rating",rating(s))
            .put("hs",value(s,"Headshots %","Headshot %","Headshots Percentage").replace("%","").trim())
            .put("headshots",value(s,"Headshots")).put("mvps",value(s,"MVPs","MVP"))
            .put("triple",value(s,"Triple Kills")).put("quad",value(s,"Quadro Kills","Quad Kills"))
            .put("aces",value(s,"Penta Kills","Aces")).put("entry",value(s,"Entry Wins","First Kills"))
            .put("clutch1",value(s,"1v1Wins","1v1 Wins")).put("clutch2",value(s,"1v2Wins","1v2 Wins"));
    }
    static void fillMissing(JSONObject dest,JSONObject source)throws JSONException{
        for(String k:new String[]{"rating","hs","headshots","mvps","triple","quad","aces","entry","clutch1","clutch2","kd","kills","deaths","assists","boardChecked"}){
            if(dest.optString(k).isEmpty()&&!source.optString(k).isEmpty())dest.put(k,source.get(k));
        }
        String srcScore=source.optString("score");
        if(hasBothScores(srcScore)&&!hasBothScores(dest.optString("score")))dest.put("score",srcScore);
        else if(dest.optString("score").isEmpty()&&!srcScore.isEmpty())dest.put("score",srcScore);
    }
    private static String boardScore(JSONObject meta,JSONArray teams,int playerTeamIdx)throws JSONException{
        String metaScore=meta==null?"":value(meta,"Score","Final Score");
        if(teams!=null&&teams.length()==2&&playerTeamIdx>=0){
            JSONObject ownStats=teams.getJSONObject(playerTeamIdx).optJSONObject("team_stats");
            JSONObject oppStats=teams.getJSONObject(1-playerTeamIdx).optJSONObject("team_stats");
            String own=ownStats==null?"":parseSingleScore(value(ownStats,"Final Score","Score"));
            String opp=oppStats==null?"":parseSingleScore(value(oppStats,"Final Score","Score"));
            if(!own.isEmpty()&&!opp.isEmpty())return own+" / "+opp;
        }
        if(hasBothScores(metaScore))return metaScore;
        return "";
    }
    static JSONObject playerDetails(JSONObject board,String playerId,String map)throws JSONException{
        JSONArray rounds=board.getJSONArray("rounds");
        JSONObject found=null;
        for(int i=0;i<rounds.length();i++){
            JSONObject round=rounds.getJSONObject(i),meta=round.optJSONObject("round_stats");
            String roundMap=meta==null?"":value(meta,"Map").replaceFirst("^de_","");
            if((rounds.length()>1||!roundMap.isEmpty()&&!map.isEmpty())&&!roundMap.equalsIgnoreCase(map))continue;
            JSONArray teams=round.getJSONArray("teams");
            for(int j=0;j<teams.length();j++){
                JSONArray players=teams.getJSONObject(j).getJSONArray("players");
                for(int k=0;k<players.length();k++){
                    JSONObject p=players.getJSONObject(k);
                    if(!playerId.equals(p.optString("player_id")))continue;
                    JSONObject ps=p.optJSONObject("player_stats");
                    if(ps==null)continue;
                    if(found!=null)return null;
                    found=details(ps);
                    if(found.optString("rating").isEmpty())found.put("rating",rating(p));
                    String fullScore=boardScore(meta,teams,j);
                    if(!fullScore.isEmpty())found.put("score",fullScore);
                }
            }
        }
        return found;
    }
    static JSONArray parse(JSONObject response)throws JSONException {
        JSONArray items=response.getJSONArray("items");
        List<JSONObject> results=new ArrayList<>();
        Set<String> ids=new HashSet<>();
        for(int i=0;i<items.length();i++){
            JSONObject item=items.getJSONObject(i),s=item.getJSONObject("stats");
            String id=value(s,"Match Id","Match ID","match_id");
            long finished=s.optLong("Match Finished At",s.optLong("finished_at",0));
            if(finished>0&&finished<100000000000L)finished*=1000L;
            if(!id.matches("[A-Za-z0-9_-]{1,80}")||finished<=0||!ids.add(id))continue;
            String result=value(s,"Result");
            String outcome=result.equals("1")?"Win":result.equals("0")?"Loss":result.equalsIgnoreCase("draw")?"Draw":"";
            JSONObject m=details(s).put("id",id).put("finished",finished)
                    .put("map",value(s,"Map").replaceFirst("^de_",""))
                    .put("score",parseScore(s))
                    .put("outcome",outcome)
                    .put("kills",value(s,"Kills")).put("deaths",value(s,"Deaths"))
                    .put("assists",value(s,"Assists")).put("kd",value(s,"K/D Ratio"));
            if(m.optString("rating").isEmpty())m.put("rating",rating(item));
            results.add(m);
        }
        if(items.length()>0&&results.isEmpty())throw new JSONException("No usable stats");
        Collections.sort(results,(a,b)->Long.compare(b.optLong("finished"),a.optLong("finished")));
        return new JSONArray(results);
    }
    // First import and re-enabling alerts establish a baseline. Never alert for historical games.
    static JSONArray update(JSONObject p,JSONArray rows,long now)throws JSONException{
        long since=p.optLong("since",now);
        JSONArray seen=p.optJSONArray("seen"), fresh=new JSONArray();
        Set<String> ids=new HashSet<>();
        if(seen!=null)for(int i=0;i<seen.length();i++)ids.add(seen.getString(i));
        java.util.Map<String,JSONObject> saved=new java.util.HashMap<>();
        JSONArray previous=p.optJSONArray("matches");
        if(previous!=null)for(int i=0;i<previous.length();i++){
            JSONObject prior=previous.getJSONObject(i);
            saved.put(prior.getString("id"),prior);
        }
        JSONArray recent=new JSONArray();
        for(int i=0;i<rows.length();i++){
            JSONObject m=rows.getJSONObject(i);
            String id=m.getString("id");
            JSONObject prior=saved.get(id);
            if(prior!=null){
                fillMissing(m,prior);
                if(m.optString("rating").isEmpty()&&prior.has("enteredRating"))m.put("enteredRating",prior.getString("enteredRating"));
            }
            if(p.optBoolean("alerts")&&seen!=null&&!ids.contains(id)&&m.getLong("finished")>=since)fresh.put(m);
            recent.put(id);
        }
        // Keep previous IDs through brief API gaps and late stat corrections.
        if(seen!=null)for(int i=0;i<seen.length()&&recent.length()<300;i++){
            String id=seen.getString(i);
            boolean found=false;
            for(int j=0;j<recent.length();j++)if(id.equals(recent.getString(j))){found=true;break;}
            if(!found)recent.put(id);
        }
        if(seen==null)p.put("since",now);
        p.put("seen",recent).put("matches",rows).put("checked",now).remove("error");
        return fresh;
    }
    private static String outcomeCode(JSONObject m){
        String o=m.optString("outcome");
        if("Win".equalsIgnoreCase(o))return "W";
        if("Loss".equalsIgnoreCase(o))return "L";
        if("Draw".equalsIgnoreCase(o))return "D";
        return "";
    }
    static String notificationTitle(String name,JSONObject m){
        String player=name==null?"":name.trim();
        String code=outcomeCode(m);
        String score=formatScore(m.optString("score"),m.optString("outcome"));
        String result=(code+" "+score).trim();
        if(result.isEmpty())return player.isEmpty()?"CS2 match finished":player;
        return player.isEmpty()?result:player+" · "+result;
    }
    static String notificationBody(JSONObject m){
        List<String> bits=new ArrayList<>();
        String map=formatMap(m.optString("map"));
        if(!map.isEmpty())bits.add(map);
        String kills=m.optString("kills").trim(),deaths=m.optString("deaths").trim(),assists=m.optString("assists").trim();
        if(!kills.isEmpty()&&!deaths.isEmpty())
            bits.add(kills+"/"+deaths+(assists.isEmpty()?"":"/"+assists));
        String kd=m.optString("kd").trim();
        if(!kd.isEmpty())bits.add("KD "+kd);
        String rating=m.optString("rating").trim();
        if(!rating.isEmpty())bits.add("R "+rating);
        else if(!m.optString("enteredRating").trim().isEmpty())bits.add("R "+m.optString("enteredRating").trim()+"*");
        return String.join(" · ",bits);
    }
    static String summary(JSONObject m){
        List<String> bits=new ArrayList<>();
        String code=outcomeCode(m);
        String score=formatScore(m.optString("score"),m.optString("outcome"));
        String result=(code+" "+score).trim();
        if(!result.isEmpty())bits.add(result);
        String body=notificationBody(m);
        if(!body.isEmpty())bits.add(body);
        return String.join(" · ",bits);
    }
}
