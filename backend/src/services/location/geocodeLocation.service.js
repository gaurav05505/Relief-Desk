import axios from 'axios';

const DEFAULT_GEOCODING_URL = 'https://nominatim.openstreetmap.org/search';
const DEFAULT_USER_AGENT = 'ReliefDesk/1.0 (disaster-response-platform)';
const GEOCODE_TIMEOUT_MS = 5000;

const isValidCoordinatePair = (longitude, latitude) =>
    typeof longitude === 'number' &&
    typeof latitude === 'number' &&
    Number.isFinite(longitude) &&
    Number.isFinite(latitude) &&
    longitude >= -180 &&
    longitude <= 180 &&
    latitude >= -90 &&
    latitude <= 90;

const hasValidMapCenter = (organization) => {
    const coords = organization?.mapCenter?.coordinates;
    if (!Array.isArray(coords) || coords.length !== 2) {
        return false;
    }
    const [lon, lat] = coords;
    return isValidCoordinatePair(lon, lat) && !(lon === 0 && lat === 0);
};

const buildQueryCandidates = (mentioned, region) => {
    const trimmed = mentioned.trim();
    const queries = [trimmed];

    if (region && typeof region === 'string' && region.trim()) {
        const cleanRegion = region.trim();
        if (!trimmed.toLowerCase().includes(cleanRegion.toLowerCase())) {
            queries.unshift(`${trimmed}, ${cleanRegion}`);
        }
    }

    return queries;
};

const deriveGeocodeConfidence = (result, aiConfidence) => {
    const specificTypes = new Set([
        'house',
        'building',
        'residential',
        'road',
        'street',
        'neighbourhood',
        'suburb',
        'quarter',
        'city_district',
        'amenity',
        'hospital',
        'school',
        'railway',
        'station',
        'village',
        'town',
        'city',
    ]);

    const addressType = result?.addresstype || result?.type || '';
    const importance = Number(result?.importance);

    if (
        aiConfidence === 'high' &&
        (specificTypes.has(addressType) || (Number.isFinite(importance) && importance >= 0.4))
    ) {
        return 'high';
    }

    return 'medium';
};

export const geocodeAddress = async (
    query,
    { organization = null, httpClient = axios } = {}
) => {
    if (!query || typeof query !== 'string' || !query.trim()) {
        return null;
    }

    const url = process.env.GEOCODING_API_URL || DEFAULT_GEOCODING_URL;
    const userAgent = process.env.GEOCODING_USER_AGENT || DEFAULT_USER_AGENT;

    const params = {
        q: query.trim(),
        format: 'jsonv2',
        addressdetails: 1,
        limit: 3,
    };

    if (hasValidMapCenter(organization)) {
        const [lon, lat] = organization.mapCenter.coordinates;
        params.viewbox = `${lon - 0.5},${lat + 0.5},${lon + 0.5},${lat - 0.5}`;
        params.bounded = 0;
    }

    const response = await httpClient.get(url, {
        params,
        headers: {
            'User-Agent': userAgent,
            Accept: 'application/json',
        },
        timeout: GEOCODE_TIMEOUT_MS,
    });

    const results = Array.isArray(response?.data) ? response.data : [];
    if (results.length === 0) {
        return null;
    }

    const top = results[0];
    const latitude = Number(top.lat);
    const longitude = Number(top.lon);

    if (!isValidCoordinatePair(longitude, latitude)) {
        return null;
    }

    return {
        latitude,
        longitude,
        coordinates: [longitude, latitude],
        displayName: top.display_name || query.trim(),
        rawResult: top,
    };
};

export const resolveIncidentLocation = async ({
    extractedLocation,
    organization = null,
    geocodeFn = geocodeAddress,
} = {}) => {
    const mentioned =
        typeof extractedLocation?.mentioned === 'string'
            ? extractedLocation.mentioned.trim()
            : '';
    const isSpecific = Boolean(extractedLocation?.is_specific);
    const aiConfidence = extractedLocation?.location_confidence || 'none';
    const explicitLat = extractedLocation?.latitude ?? null;
    const explicitLon = extractedLocation?.longitude ?? null;

    // 1. Victim provided explicit valid coordinates
    if (explicitLat !== null && explicitLon !== null) {
        if (isValidCoordinatePair(explicitLon, explicitLat)) {
            return {
                hasReliableCoordinates: true,
                coordinates: [explicitLon, explicitLat],
                latitude: explicitLat,
                longitude: explicitLon,
                locationText: mentioned || `${explicitLat}, ${explicitLon}`,
                locationConfidence: 'high',
                locationSource: 'explicit_coordinates',
                needsLocationReview: false,
                reason: null,
            };
        }

        return {
            hasReliableCoordinates: false,
            coordinates: null,
            latitude: null,
            longitude: null,
            locationText: mentioned,
            locationConfidence: 'low',
            locationSource: 'none',
            needsLocationReview: true,
            reason: 'Explicit coordinates were out of valid geographic bounds',
        };
    }

    // 2. Missing location
    if (!mentioned) {
        return {
            hasReliableCoordinates: false,
            coordinates: null,
            latitude: null,
            longitude: null,
            locationText: '',
            locationConfidence: 'none',
            locationSource: 'none',
            needsLocationReview: true,
            reason: 'No location mentioned in emergency report',
        };
    }

    // 3. Vague / non-specific location — never perform unreliable geo-matching
    if (!isSpecific || aiConfidence === 'low' || aiConfidence === 'none') {
        return {
            hasReliableCoordinates: false,
            coordinates: null,
            latitude: null,
            longitude: null,
            locationText: mentioned,
            locationConfidence: 'low',
            locationSource: 'none',
            needsLocationReview: true,
            reason: 'Location description is vague and requires coordinator verification',
        };
    }

    // 4. Specific location text — geocode with org region context
    const queries = buildQueryCandidates(mentioned, organization?.region);

    for (const query of queries) {
        try {
            const geocoded = await geocodeFn(query, { organization });
            if (geocoded && isValidCoordinatePair(geocoded.longitude, geocoded.latitude)) {
                const confidence = deriveGeocodeConfidence(
                    geocoded.rawResult,
                    aiConfidence
                );

                return {
                    hasReliableCoordinates: true,
                    coordinates: geocoded.coordinates,
                    latitude: geocoded.latitude,
                    longitude: geocoded.longitude,
                    locationText: mentioned,
                    locationConfidence: confidence,
                    locationSource: 'geocoder',
                    needsLocationReview: false,
                    reason: null,
                };
            }
        } catch (error) {
            console.warn(
                `[Geocoder] Lookup failed for "${query}":`,
                error.message
            );
        }
    }

    return {
        hasReliableCoordinates: false,
        coordinates: null,
        latitude: null,
        longitude: null,
        locationText: mentioned,
        locationConfidence: aiConfidence === 'high' ? 'medium' : 'low',
        locationSource: 'none',
        needsLocationReview: true,
        reason: 'Could not geocode location reliably; requires verification',
    };
};
