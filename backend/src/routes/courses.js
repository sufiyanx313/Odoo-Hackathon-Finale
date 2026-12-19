const express = require('express');
const pool = require('../db/db.cjs');
const { readCourses, cacheCourses } = require('../cache/courses');

const router = express.Router();

const COURSES_QUERY = `
SELECT id, name, vehicle_type, price, included, minutes,
       extra_price, simulators, theory, pickup, rto_support
FROM courses
WHERE active
ORDER BY id;
`;

// GET /api/v1/courses
router.get('/courses', async (req, res) => {
  try {
    const cachedCourses = await readCourses();
    if (cachedCourses !== null) return res.status(200).json({ data: cachedCourses });

    const { rows } = await pool.query(COURSES_QUERY);
    await cacheCourses(rows);
    return res.status(200).json({ data: rows });
  } catch (err) {
    console.error('Failed to query courses:', (err && err.code) || 'DB_ERROR');
    return res.status(500).json({ error: { message: 'Failed to load courses' } });
  }
});

module.exports = router;

