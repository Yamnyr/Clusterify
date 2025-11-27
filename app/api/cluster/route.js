import { getServerSession } from "next-auth";
import { authOptions } from "../auth/[...nextauth]/route";
import SpotifyWebApi from "spotify-web-api-node";
import axios from "axios";
import { kmeans } from "ml-kmeans";
import { NextResponse } from "next/server";
import { PCA } from "ml-pca";

// Spotify config
const spotifyApi = new SpotifyWebApi({
    clientId: process.env.SPOTIFY_CLIENT_ID,
    clientSecret: process.env.SPOTIFY_CLIENT_SECRET,
});

// Helpers
const chunkArray = (array, size) => {
    const result = [];
    for (let i = 0; i < array.length; i += size) {
        result.push(array.slice(i, i + size));
    }
    return result;
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Normalisation min-max 2D dataset
const normalizeDataset = (data) => {
    const transposed = data[0].map((_, colIndex) => data.map(row => row[colIndex]));
    const normalized = transposed.map(col => {
        const min = Math.min(...col);
        const max = Math.max(...col);
        return col.map(v => (max - min === 0 ? 0.5 : (v - min) / (max - min)));
    });
    return normalized[0].map((_, i) => normalized.map(col => col[i]));
};

export async function POST(req) {
    const session = await getServerSession(authOptions);
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { playlistId, k } = await req.json();
    spotifyApi.setAccessToken(session.accessToken);

    try {
        // 1. Récupérer tous les sons
        let allTracks = [], offset = 0, hasNext = true;
        while (hasNext) {
            const data = await spotifyApi.getPlaylistTracks(playlistId, { limit: 100, offset });
            const cleanTracks = data.body.items.map(i => i.track).filter(t => t && t.id);
            allTracks.push(...cleanTracks);
            hasNext = !!data.body.next;
            offset += 100;
        }
        if (allTracks.length === 0) return NextResponse.json({ error: "Playlist vide ou inaccessible" }, { status: 400 });

        // 2. Spotify IDs -> Reccobeats
        const spotifyIds = allTracks.map(t => t.id);
        const spotifyIdChunks = chunkArray(spotifyIds, 40);
        let reccoTracks = [];
        for (const chunk of spotifyIdChunks) {
            try {
                const response = await axios.get(`https://api.reccobeats.com/v1/track?ids=${chunk.join(",")}`);
                if (response.data.content) reccoTracks.push(...response.data.content);
            } catch (e) { console.error("Erreur Reccobeats Track:", e.message); }
            await sleep(100);
        }

        // 3. Reccobeats IDs -> Features
        const reccoIds = reccoTracks.map(t => t.id);
        const reccoIdChunks = chunkArray(reccoIds, 40);
        let features = [];
        for (const chunk of reccoIdChunks) {
            try {
                const response = await axios.get(`https://api.reccobeats.com/v1/audio-features?ids=${chunk.join(",")}`);
                if (response.data.content) features.push(...response.data.content);
            } catch (e) { console.error("Erreur Reccobeats Features:", e.message); }
            await sleep(100);
        }

        if (features.length < 2) return NextResponse.json({ error: "Pas assez de données audio pour clustering." }, { status: 400 });

        // 4. Préparer dataset
        const rawDataset = features.map(f => [
            f.acousticness * 0.5,
            f.danceability * 2,
            f.energy * 2,
            f.valence * 2,
            f.tempo / 200,
            (f.loudness + 60) / 60, // rescale loudness
            f.instrumentalness,
            f.liveness,
            f.speechiness
        ]);

        const dataset = normalizeDataset(rawDataset);

        // 4B. Méthode du coude si K non fourni
        function computeSSE(points, centroids, assignments) {
            let sse = 0;
            points.forEach((p, idx) => {
                const c = centroids[assignments[idx]];
                const dist = Math.sqrt(p.reduce((sum, val, i) => sum + (val - c[i]) ** 2, 0));
                sse += dist ** 2;
            });
            return sse;
        }

        let chosenK = k, elbowData = [];
        if (!k) {
            const maxK = Math.min(10, dataset.length);
            for (let testK = 1; testK <= maxK; testK++) {
                const km = kmeans(dataset, testK, { initialization: "kmeans++" });
                const sse = computeSSE(dataset, km.centroids, km.clusters);
                elbowData.push({ k: testK, sse });
                if (testK > 2) {
                    const diff1 = elbowData[testK - 2].sse - elbowData[testK - 1].sse;
                    const diff2 = elbowData[testK - 1].sse - sse;
                    if (diff2 < diff1 * 0.4) { chosenK = testK - 1; break; }
                }
            }
            if (!chosenK) chosenK = 3;
        }

        // 5. K-means final
        const result = kmeans(dataset, chosenK, { initialization: "kmeans++" });
        const clusters = Array.from({ length: chosenK }, () => []);
        result.clusters.forEach((clusterIndex, i) => clusters[clusterIndex].push(features[i]));

        // 6. PCA 2D
        const pca = new PCA(dataset);
        const coordinates = pca.predict(dataset, { nComponents: 2 }).to2DArray();
        const scatter = coordinates.map((coord, i) => ({
            x: coord[0],
            y: coord[1],
            cluster: result.clusters[i],
            trackId: features[i].id
        }));

        return NextResponse.json({
            clusters,
            elbow: elbowData,
            kUsed: chosenK,
            scatter,
            totalProcessed: features.length,
            originalCount: allTracks.length
        });

    } catch (error) {
        console.error("Erreur globale:", error);
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
