const express = require('express');
const router = express.Router();

const health = require('../controllers/healthController');

const authRoutes = require('./authRoutes');
const userRoutes = require('./userRoutes');
const careerRoutes = require('./careerRoutes');
const subjectRoutes = require('./subjectRoutes');
const sectionRoutes = require('./sectionRoutes');
const studentRoutes = require('./studentRoutes');
const teacherRoutes = require('./teacherRoutes');
const registrationRoutes = require('./registrationRoutes');
const registrationDetailRoutes = require('./registrationDetailRoutes');
const pensumRoutes = require('./pensumRoutes');
const pensumSubjectRoutes = require('./pensumSubjectRoutes');
const subjectPrerequisiteRoutes = require('./subjectPrerequisiteRoutes');
const roleRoutes = require('./roleRoutes');
const academicPeriodRoutes = require('./academicPeriodRoutes');
const auditLogRoutes = require('./auditLogRoutes');
const documentRequestRoutes = require('./documentRequestRoutes');
const semesterRoutes = require('./semesterRoutes');
const stateRoutes = require('./stateRoutes');
const municipalityRoutes = require('./municipalityRoutes');
const parishRoutes = require('./parishRoutes');
const preRegistrationRoutes = require('./preRegistrationRoutes');
const preDocumentRoutes = require('./preDocumentRoutes');
const dashboardRoutes = require('./dashboardRoutes');
const notificationRoutes = require('./notificationRoutes');
const academicHistoryRoutes = require('./academicHistoryRoutes');
const academicTitleRoutes = require('./academicTitleRoutes');
const classroomRoutes = require('./classroomRoutes');
const chatbotRoutes = require('./chatbotRoutes');
const backupRoutes = require('./backupRoutes');


router.get('/', health.ping);
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/careers', careerRoutes);
router.use('/subjects', subjectRoutes);
router.use('/sections', sectionRoutes);
router.use('/students', studentRoutes);
router.use('/teachers', teacherRoutes);
router.use('/registrations', registrationRoutes);
router.use('/registration-details', registrationDetailRoutes);
router.use('/pensums', pensumRoutes);
router.use('/pensum-subjects', pensumSubjectRoutes);
router.use('/prerequisites', subjectPrerequisiteRoutes);
router.use('/roles', roleRoutes);
router.use('/periods', academicPeriodRoutes);
router.use('/audit-logs', auditLogRoutes);
router.use('/document-requests', documentRequestRoutes);
router.use('/semesters', semesterRoutes);
router.use('/states', stateRoutes);
router.use('/municipalities', municipalityRoutes);
router.use('/parishes', parishRoutes);
router.use('/pre-registrations', preRegistrationRoutes);
router.use('/pre-documents', preDocumentRoutes);
router.use('/dashboard', dashboardRoutes);
router.use('/notifications', notificationRoutes);
router.use('/academic-history', academicHistoryRoutes);
router.use('/academic-titles', academicTitleRoutes);
router.use('/classrooms', classroomRoutes);
router.use('/chatbot', chatbotRoutes);
router.use('/backup', backupRoutes);


module.exports = router;
