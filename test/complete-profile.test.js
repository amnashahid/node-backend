const test = require("node:test");
const assert = require("node:assert/strict");

const User = require("../src/models/User");
const Address = require("../src/models/Address");
const StoreSettings = require("../src/models/StoreSettings");
const DeliveryCharge = require("../src/models/deliveryCharge.model");
const { completeProfile } = require("../src/controllers/auth.controller");
const { getDistanceKm } = require("../src/services/delivery.service");

async function complete(t, { store, tiers, latitude = 0, longitude = 1 }) {
  const user = {
    _id: "user-id",
    phoneVerified: true,
    save: t.mock.fn(async () => {}),
  };
  t.mock.method(StoreSettings, "findOne", async () => store);
  t.mock.method(DeliveryCharge, "findOne", async () =>
    tiers === null ? null : { tiers }
  );
  const findUser = t.mock.method(User, "findById", async () => user);
  const createAddress = t.mock.method(Address, "create", async (address) => ({
    _id: "address-id",
    ...address,
  }));

  const res = {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
  let error;
  await completeProfile(
    {
      body: { firstName: "Jane", lastName: "Doe", address: "Home", latitude, longitude },
      user: { userId: "user-id" },
    },
    res,
    (err) => { error = err; }
  );
  assert.ifError(error);
  return { res, user, findUser, createAddress };
}

const store = { lat: 0, lon: 0 };
const distance = getDistanceKm(0, 1, store.lat, store.lon);

test("completes profile within the final delivery tier", async (t) => {
  const { res, user, createAddress } = await complete(t, {
    store,
    tiers: [{ minKm: 0, maxKm: 10 }, { minKm: 10, maxKm: distance + 1 }],
  });

  assert.equal(res.statusCode, 200);
  assert.equal(user.profileCompleted, true);
  assert.equal(res.body.data.address.longitude, 1);
  assert.equal(createAddress.mock.callCount(), 1);
  assert.equal(user.save.mock.callCount(), 1);
});

test("rejects distances at or beyond the last tier's exclusive maximum", async (t) => {
  const { res, createAddress } = await complete(t, {
    store,
    tiers: [{ minKm: 0, maxKm: 10 }, { minKm: 10, maxKm: distance }],
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.data.distanceKm, Number(distance.toFixed(2)));
  assert.equal(createAddress.mock.callCount(), 0);
});

test("rejects a location beyond the last tier", async (t) => {
  const { res } = await complete(t, {
    store,
    tiers: [{ minKm: 0, maxKm: distance - 1 }],
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, "OUTSIDE_DELIVERY_AREA");
});

test("requires a configured delivery tier", async (t) => {
  const { res, createAddress } = await complete(t, { store, tiers: [] });

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.message, "The delivery area is not configured.");
  assert.equal(createAddress.mock.callCount(), 0);
});

test("requires delivery charge configuration", async (t) => {
  const { res } = await complete(t, { store, tiers: null });
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.message, "The delivery area is not configured.");
});

test("requires valid store coordinates", async (t) => {
  const { res } = await complete(t, {
    store: { lat: 0 },
    tiers: [{ minKm: 0, maxKm: 10 }],
  });

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.message, "Delivery service is not configured correctly.");
});

test("rejects missing or invalid customer coordinates", async (t) => {
  const { res, findUser } = await complete(t, {
    store,
    tiers: [{ minKm: 0, maxKm: 10 }],
    latitude: null,
  });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.message, "A valid delivery location is required.");
  assert.equal(findUser.mock.callCount(), 0);
});

test("accepts numeric coordinate strings", async (t) => {
  const { res } = await complete(t, {
    store,
    tiers: [{ minKm: 0, maxKm: distance + 1 }],
    latitude: "0",
    longitude: "1",
  });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data.address.longitude, 1);
});
