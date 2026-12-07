/** Modelo Sequelize de disponibilidad horaria docente por período (Mapeado a tr_teacher_availability). */
module.exports = (sequelize, DataTypes) => {
  const TeacherAvailability = sequelize.define('TeacherAvailability', {
    id_availability: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
      field: 'avail_id',
    },
    id_teacher: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'teach_id',
      references: {
        model: 'tm_teach',
        key: 'teach_id',
      },
      onDelete: 'CASCADE',
    },
    id_period: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: 'perio_id',
      references: {
        model: 'tm_perio',
        key: 'perio_id',
      },
      onDelete: 'CASCADE',
    },
    day_of_week: {
      type: DataTypes.STRING(20),
      allowNull: false,
      field: 'avail_day',
    },
    start_time: {
      type: DataTypes.STRING(10),
      allowNull: false,
      field: 'avail_start',
    },
    end_time: {
      type: DataTypes.STRING(10),
      allowNull: false,
      field: 'avail_end',
    },
  }, {
    tableName: 'tr_teacher_availability',
    timestamps: false,
  });

  return TeacherAvailability;
};
